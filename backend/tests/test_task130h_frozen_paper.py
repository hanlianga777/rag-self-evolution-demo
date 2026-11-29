import json

from fastapi.testclient import TestClient

from api_fixture import main
from app.governance import GovernanceStore


def test_reads_only_compatible_saved_papers(tmp_path, monkeypatch):
    store = GovernanceStore(tmp_path / 'demo.db')
    monkeypatch.setattr(main, 'store', store)
    main_rows = [{'id': 'one', 'display_id': 'Q01', 'test_category': 'positive', 'question': '冻结原题'}]
    backup_rows = [
        {'id': 'two', 'coverage_slot': 'B01', 'replace_slot': 'Q01', 'test_category': 'positive', 'question': '备用题'},
        {'id': 'three', 'coverage_slot': 'B02', 'replace_slot': 'Q01', 'test_category': 'negative', 'question': '不同题型'},
    ]

    def save(id, rows, status, corpus, date):
        snapshot = {'question_ids': [row['id'] for row in rows], 'questions': rows,
                    'corpus_fingerprint': {'id': corpus}, 'generation_run_id': 'saved-' + id}
        with store.connection() as db:
            db.execute('INSERT INTO dataset_versions VALUES (?,?,?,?,?)',
                       (id, status, 'human_review', json.dumps(snapshot), date))

    save('paper', main_rows, 'approved', 'corpus-a', '2026-01-01')
    save('backup', backup_rows, 'backup_frozen', 'corpus-a', '2026-01-02')
    save('newer', [], 'backup_frozen', 'corpus-b', '2026-01-03')
    with store.connection() as db:
        for date, score in [('2025-12-31', 90), ('2026-01-02', 20)]:
            result = json.dumps({'status': 'passed' if score >= 85 else 'failed', 'score': score})
            db.execute("INSERT INTO probe_results(question_id, result_json, created_at) VALUES ('one', ?, ?)", (result, date))
            db.execute("INSERT INTO qc_results(question_id, status, result_json, created_at) VALUES ('one', 'recorded', ?, ?)", (result, date))
        db.execute("""INSERT INTO review_events(question_id, gate, decision, actor, created_at)
            VALUES ('one', 'dataset', 'dataset_confirmed', 'reviewer', '2025-12-31')""")
    client = TestClient(main.app)
    response = client.get('/api/governance/frozen-paper/paper')
    assert response.status_code == 200
    view = response.json()
    question = view['paper']['questions'][0]
    assert question['question'] == '冻结原题'
    assert question['probe']['score'] == question['qc_score'] == 90
    assert question['human_reviewed'] is True
    assert view['backup']['id'] == 'backup'
    assert [row.get('replace_slot') for row in view['backup']['questions']] == ['Q01', None]
    assert client.get('/api/governance/frozen-paper/backup').status_code == 404


def test_recent_candidates_are_selected_before_limit(tmp_path, monkeypatch):
    store = GovernanceStore(tmp_path / 'demo.db')
    monkeypatch.setattr(main, 'store', store)
    with store.connection() as db:
        db.execute("DELETE FROM questions")
        for i in range(54):
            date = f'2026-01-{1 + i // 24:02}T{i % 24:02}:00:00+00:00'
            db.execute("""INSERT INTO questions
                (id, stage, legacy_question_type, test_category, review_status, probe_status, qc_status, question,
                 reference_answer, evidence_json, raw_json, created_at, updated_at)
                VALUES (?, ?, 'positive', 'positive', 'human_review_pending', 'probe_pending', 'qc_pending',
                        '题目', '答案', '[]', '{}', ?, ?)""",
                (f'q{i}', 'candidate' if i < 52 else 'golden', date, date))
    response = TestClient(main.app).get('/api/governance/recent-candidates')
    assert response.status_code == 200
    view = response.json()
    assert view['total'] == 52
    assert [row['id'] for row in view['rows']] == [f'q{i}' for i in range(51, 1, -1)]
