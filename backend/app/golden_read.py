"""Read-only Golden table projection from frozen questions and saved assessments."""
import json

from .diagnostic_categories import DIAGNOSTIC_CATEGORIES


def _paper_question(question):
    validation = question.get('validation') or {}
    return {
        'id': question['id'],
        'slot': question.get('display_id') or question.get('coverage_slot'),
        'question': question.get('question') or question.get('user_query'),
        'test_category': question.get('test_category') or question.get('evaluation_group'),
        'subtype': question.get('question_subtype'),
        'method': question.get('generation_method'),
        'negative_subtype': question.get('negative_subtype') or question.get('expected_behavior'),
        'stage': question.get('test_node') or question.get('assessment_stage'),
        'topic': question.get('topic_cluster') or question.get('business_topic'),
        'difficulty': question.get('difficulty'),
        'realism_note': question.get('realism_note'),
        'reference_answer': question.get('reference_answer') or question.get('expected_response'),
        'validity': validation.get('valid'),
        'evidence': question.get('evidence') or [],
        'locations': validation.get('evidence_locations') or [],
        'sources': (question.get('business_requirements') or {}).get('sources') or [],
        'replace_slot': question.get('replace_slot'),
    }


def _attach_quality(db, rows, cutoff=None):
    if not rows:
        return
    inputs = [row['id'] for row in rows]
    ids = ','.join('?' for _ in inputs)
    before = 'AND julianday(created_at) <= julianday(?)' if cutoff else ''
    params = (*inputs, cutoff) if cutoff else inputs
    probes = {r['question_id']: dict(r) for r in db.execute(f"""
        SELECT question_id, json_extract(result_json,'$.status') status,
            json_extract(result_json,'$.score') score,
            json_extract(result_json,'$.probe_details.classification') classification,
            json_extract(result_json,'$.probe_details.probe_execution_status') execution_status
        FROM probe_results WHERE id IN (
            SELECT MAX(id) FROM probe_results WHERE question_id IN ({ids}) {before} GROUP BY question_id)
    """, params)}
    scores = dict(db.execute(f"""
        SELECT question_id, json_extract(result_json,'$.score') FROM qc_results WHERE id IN (
            SELECT MAX(id) FROM qc_results WHERE question_id IN ({ids}) {before} GROUP BY question_id)
    """, params))
    reviews = dict(db.execute(f"""
        SELECT question_id, decision FROM review_events WHERE id IN (
            SELECT MAX(id) FROM review_events WHERE question_id IN ({ids}) AND gate='dataset'
                {before} GROUP BY question_id)
    """, params))
    for row in rows:
        row['probe'] = probes.get(row['id'])
        row['qc_score'] = scores.get(row['id'])
        decision = reviews.get(row['id'])
        if decision is not None or not cutoff:
            row['human_reviewed'] = decision in {'approved', 'dataset_confirmed'}


def recent_candidates(store):
    with store.connection() as db:
        db.execute("BEGIN")
        total = db.execute("SELECT COUNT(*) FROM questions WHERE stage='candidate'").fetchone()[0]
        saved = db.execute("""
            SELECT * FROM questions WHERE stage='candidate' ORDER BY created_at DESC, id DESC LIMIT 50
        """).fetchall()
        rows = []
        for record in saved:
            item = store._row(record)
            raw = item['raw']
            row = _paper_question({**raw, **{key: item[key] for key in
                ('id', 'question', 'reference_answer', 'evidence', 'test_category', 'negative_subtype')}})
            rows.append({**row, 'source': raw.get('source'), 'created_at': item['created_at'],
                         'review_status': item['review_status']})
        _attach_quality(db, rows)
    return {'total': total, 'rows': rows}


def frozen_paper_view(store, snapshot_id):
    """Project the approved paper and its saved replacement pool without reading live questions."""
    with store.connection() as db:
        paper = db.execute("SELECT * FROM dataset_versions WHERE id=? AND status='approved'", (snapshot_id,)).fetchone()
        if paper is None:
            return None
        snapshot = json.loads(paper['snapshot_json'])
        fingerprint = snapshot.get('corpus_fingerprint')
        backup = next(((row, saved) for row in db.execute(
            "SELECT * FROM dataset_versions WHERE status='backup_frozen' ORDER BY created_at DESC, id DESC")
            if fingerprint and (saved := json.loads(row['snapshot_json'])).get('corpus_fingerprint') == fingerprint), None)

    def project(row, saved):
        questions = {question['id']: question for question in saved.get('questions', [])}
        projected = [_paper_question(questions.get(question_id, {'id': question_id}))
                     for question_id in saved.get('question_ids', [])]
        return {'id': row['id'], 'created_at': row['created_at'],
                'generation_run_id': saved.get('generation_run_id'), 'questions': projected}

    main = project(paper, snapshot)
    with store.connection() as db:
        _attach_quality(db, main['questions'], paper['created_at'])
    reserve = project(*backup) if backup else None
    if reserve:
        slots = {question['slot']: question['test_category'] for question in main['questions'] if question['slot']}
        for question in reserve['questions']:
            category = question['test_category']
            if not category or slots.get(question['replace_slot']) != category:
                question['replace_slot'] = None
    return {'paper': main, 'backup': reserve}


def probe_subject(question):
    # Scoring rubrics do not determine question validity or evidence retrieval.
    raw = question.get('raw') or question
    return {key:question.get(key, raw.get(key)) for key in
            ('question','evidence','test_category','negative_subtype','expected_behavior','ablation_attribute')}


def project_question_rows(store, rows, *, snapshot=None):
    if not rows:
        return rows
    identity = store.current_baseline_identity()
    with store.connection() as db:
        if snapshot is None:
            saved = db.execute('SELECT snapshot_json FROM dataset_versions WHERE id=?',(identity.get('current_golden_id'),)).fetchone()
            snapshot = json.loads(saved[0]) if saved else {}
        parent_id = snapshot.get('scoring_revision', {}).get('parent_id')
        saved = db.execute('SELECT snapshot_json FROM dataset_versions WHERE id=?',(parent_id,)).fetchone() if parent_id else None
        parent = json.loads(saved[0]) if saved else None
        frozen = {q['id']:q for q in snapshot.get('questions', [])}
        prior = {q['id']:q for q in (parent or {}).get('questions', [])}
        ids = [r['id'] for r in rows]
        placeholders = ','.join('?' for _ in ids)
        probes = {r['question_id']:dict(r) for r in db.execute(f"""SELECT p.question_id,p.id,
            json_extract(result_json,'$.score') score,
            json_extract(result_json,'$.probe_details.classification') classification,
            json_extract(result_json,'$.probe_details.probe_execution_status') execution_status,
            json_extract(result_json,'$.execution_identity.corpus_fingerprint') corpus
            FROM probe_results p WHERE p.id=(SELECT MAX(id) FROM probe_results WHERE question_id=p.question_id)
            AND p.question_id IN ({placeholders})""",ids)}
        qcs = {r['question_id']:{'score':r['score']} for r in db.execute(f"""SELECT q.question_id,json_extract(result_json,'$.score') score FROM qc_results q
            WHERE q.id=(SELECT MAX(id) FROM qc_results WHERE question_id=q.question_id) AND q.question_id IN ({placeholders})""",ids)}
        cases = {r['question_id']:{'passed':bool(r['passed']) if r['passed'] is not None else None,
            'diagnosis_category':r['category'] or {'Retrieval':'检索层问题','Ranking':'检索层问题','Generation':'生成层问题','Safety':'安全边界问题','Performance':'性能问题'}.get(r['root'])}
            for r in db.execute("""SELECT question_id,json_extract(result_json,'$.passed') passed,
                json_extract(result_json,'$.diagnostic_view.diagnosis_category') category,
                json_extract(result_json,'$.primary_root_cause') root FROM evaluation_case_results WHERE run_id=?""",(identity.get('current_baseline_id'),))}
    result = []
    for row in rows:
        q = frozen.get(row['id']) or {**(row.get('raw') or {}), **row}
        requirements = q.get('business_requirements') or (q.get('raw') or {}).get('business_requirements') or {}
        sources = requirements.get('sources') or []
        labels = []
        for source in sources:
            if source.get('document_name') and source.get('page_start') is not None:
                pages = str(source['page_start']) + (f"–{source['page_end']}" if source.get('page_end') not in (None,source['page_start']) else '')
                labels.append(f"{source['document_name']} · 第 {pages} 页")
        probe = probes.get(row['id'])
        source_id = snapshot.get('id')
        if parent:
            # Inheritance is allowed only for an unchanged Probe subject/corpus.
            eligible = (row['id'] in prior and probe_subject(prior[row['id']]) == probe_subject(q)
                        and parent.get('corpus_fingerprint') == snapshot.get('corpus_fingerprint'))
            if not eligible:
                probe = None
            else:
                source_id = parent_id
        if probe:
            if probe['corpus'] and json.loads(probe['corpus']) != snapshot.get('corpus_fingerprint'):
                probe = None
            else:
                probe = {'id':probe['id'],'score':probe['score'],'classification':probe['classification'],
                    'execution_status':probe['execution_status'], 'association':{'source_dataset_id':source_id,
                    'target_dataset_id':snapshot.get('id'),'reason':'题目、证据、题型、预期行为、消融属性及知识身份一致；评分要点不参与Probe'}}
        category = cases.get(row['id'], {}).get('diagnosis_category')
        if category not in {r['label'] for r in DIAGNOSTIC_CATEGORIES}:
            category = None
        result.append({**row, 'probe':probe, 'qc':qcs.get(row['id'],row.get('qc')),
            'knowledge_topic':(q.get('topic_cluster') or (row.get('raw') or {}).get('topic_cluster')),
            'source_summary':'；'.join(dict.fromkeys(labels)) or ('不适用（负向题（Negative）无标准证据）' if q.get('test_category')=='negative' else None),
            'scoring_summary':{'required':len(requirements['required_checks']),'auxiliary':len(requirements.get('auxiliary_information',[]))} if 'required_checks' in requirements else None,
            'baseline_result':{**cases[row['id']], 'diagnosis_category':category} if row['id'] in cases else None})
    return result
