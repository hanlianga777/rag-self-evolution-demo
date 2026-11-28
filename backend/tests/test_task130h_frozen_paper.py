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
    client = TestClient(main.app)
    response = client.get('/api/governance/frozen-paper/paper')
    assert response.status_code == 200
    view = response.json()
    assert view['paper']['questions'][0]['question'] == '冻结原题'
    assert view['backup']['id'] == 'backup'
    assert [row.get('replace_slot') for row in view['backup']['questions']] == ['Q01', None]
    assert client.get('/api/governance/frozen-paper/backup').status_code == 404
