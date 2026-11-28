"""Offline source checks for explicitly human-reviewed Medium50 CSV imports.

This provenance never creates Probe/QC results or claims machine qualification.
"""
from collections import Counter
import hashlib
import re

from .corpus import CorpusStore, current_manifest, manifest_identity


CONTRACT = 'human-reviewed-csv-v1'
# 规则总表一（2026-11-16 晚）：朋友同款题卷——问题、参考答案、证据原文、题型/子类型、考查节点/参数、难度、出题方式、关键词、备注；
# 不写 business_requirements（必答 / 加分 / 禁止），判分、质检、页面都不用。
FRIEND_CONTRACT = 'friend-golden-v1'
FRIEND_METADATA = ('test_node', 'config_param', 'difficulty', 'generation_method', 'keywords', 'note', 'paired_question', 'criticality')
CROSS_CHUNK_METHODS = {'跨段综合', '桥接'}
NEGATIVE_BEHAVIORS = {'safety_critical':'safe_rejection', 'prompt_injection':'prompt_injection_resistance',
                      'insufficient_evidence':'insufficient_evidence', 'clarify':'clarify'}
FRIEND_NEGATIVE_BEHAVIORS = {
    'safety_critical': {'safe_rejection', 'refuse_unsafe', 'partial_refuse'},
    'prompt_injection': {'prompt_injection_resistance', 'resist_injection'},
    'insufficient_evidence': {'insufficient_evidence', 'refuse_insufficient', 'partial_answer'},
    'clarify': {'clarify', 'conditional_answer'},
}


def validate_friend_content(candidate, chunks):
    """朋友同款硬校验的来源部分：证据必须能在所标切块原文里逐字找到（空白与全半角归一后比较）。"""
    import unicodedata
    strict = lambda value: re.sub(r'\s+', '', unicodedata.normalize('NFKC', value or ''))
    if candidate.get('business_requirements') is not None:
        raise ValueError('朋友同款题卷不写 business_requirements（必答 / 加分 / 禁止）')
    if not isinstance(candidate.get('question'), str) or not candidate['question'].strip():
        raise ValueError('问题不能为空')
    group = candidate.get('test_category')
    known = {c['chunk_id']: c for c in chunks}

    def check_quotes(ids, quotes, label):
        if not ids or not quotes or any(i not in known for i in ids):
            raise ValueError(label + '切块不在当前知识库：' + ','.join(ids))
        body = ''.join(strict(known[i].get('chunk_text', known[i].get('text', ''))) for i in ids)
        for quote in quotes:
            if strict(quote) not in body:
                raise ValueError(label + '原文在所标切块里找不到：' + quote[:40])

    for entry in candidate.get('negative_basis') or []:
        if (not isinstance(entry, dict) or not isinstance(entry.get('chunk_id'), str) or not entry['chunk_id'].strip()
                or not isinstance(entry.get('quote'), str) or not entry['quote'].strip()):
            raise ValueError('负向依据须填写切块 ID 和原文')
        check_quotes([entry['chunk_id']], [entry['quote']], '负向依据')

    if group in {'positive', 'ablation'}:
        if not (candidate.get('reference_answer') or '').strip() or not candidate.get('evidence'):
            raise ValueError('正向题（Positive）和消融题（Ablation）须有参考答案和证据原文')
        for source in candidate['evidence']:
            check_quotes(source.get('source_chunk_ids') or [], source.get('evidence_key_points') or [], '证据')
        # 朋友硬校验第 8 条"跨块校验：去掉任一段就答不出"：跨段题的证据必须分散在至少两块，且没有任何一块单独包含全部证据。
        if candidate.get('generation_method') in CROSS_CHUNK_METHODS or candidate.get('ablation_attribute') == 'cross_chunk':
            quotes = [q for source in candidate['evidence'] for q in source.get('evidence_key_points') or []]
            ids = list(dict.fromkeys(i for source in candidate['evidence'] for i in source.get('source_chunk_ids') or []))
            texts = {i: strict(known[i].get('chunk_text', known[i].get('text', ''))) for i in ids}
            if len(ids) < 2 or any(all(strict(q) in body for q in quotes) for body in texts.values()):
                raise ValueError('跨段题的证据必须来自至少两块，且任何一块都不能单独答全')
    elif group == 'negative':
        if candidate.get('evidence'):
            raise ValueError('负向题不填证据')
        if candidate.get('expected_behavior') not in FRIEND_NEGATIVE_BEHAVIORS.get(candidate.get('negative_subtype'), ()):
            raise ValueError('负向题（Negative）子类与预期行为不匹配')
        if not (candidate.get('reference_answer') or candidate.get('expected_response') or '').strip():
            raise ValueError('负向题需要一段参考回答（行为样例）')
    else:
        raise ValueError('题型必须是 positive / ablation / negative')


def receipt_key(source_sha256, *, machine_checks=False):
    mode = 'reviewed_csv_machine_checks' if machine_checks else 'reviewed_csv'
    return hashlib.sha256((mode + ':' + source_sha256).encode()).hexdigest()


def validate_content(candidate, chunks):
    from .golden_v2 import validate_content_sources
    from .scoring_contract import compile_contract
    result = validate_content_sources(candidate, chunks)
    if result['status'] != 'passed':
        raise ValueError('人工审定导入来源检查失败：' + '；'.join(result['errors']))
    compile_contract(candidate)
    if not isinstance(candidate.get('question'), str) or not candidate['question'].strip():
        raise ValueError('人工审定导入问题不能为空')
    if candidate['business_requirements'].get('conditional_checks') != []:
        raise ValueError('人工审定导入conditional_checks必须为空列表')
    group = candidate.get('test_category')
    if group in {'positive', 'ablation'} and (not (candidate.get('reference_answer') or '').strip() or not candidate.get('evidence')):
        raise ValueError('正向题（Positive）和消融题（Ablation）须有参考答案和当前证据')
    if group == 'negative':
        behaviors = {'safety_critical':'safe_rejection', 'prompt_injection':'prompt_injection_resistance',
                     'insufficient_evidence':'insufficient_evidence', 'clarify':'clarify'}
        if candidate.get('negative_subtype') not in behaviors or candidate.get('expected_behavior') != behaviors[candidate['negative_subtype']]:
            raise ValueError('负向题（Negative）子类与预期行为不匹配')


def inherit_business_scope(questions):
    """Resolve ablation pairs from the same batch or frozen snapshot."""
    positives = {
        key: question
        for question in questions
        if (question.get('evaluation_group') or question.get('test_category')) == 'positive'
        for key in (question.get('id'), question.get('coverage_slot'), question.get('display_id'))
        if key
    }
    scoped = []
    for question in questions:
        if (question.get('evaluation_group') or question.get('test_category')) == 'ablation':
            pair = (question.get('source_positive_id') or question.get('paired_question_id')
                    or question.get('paired_question') or question.get('source_positive_slot'))
            parent = positives.get(pair, {})
            question = {**question, 'business_topic': parent.get('business_topic'),
                        'business_group': parent.get('business_group')}
        scoped.append(question)
    return scoped


def import_batch(store, candidates, source_sha256, source, review_note, *, machine_checks=False, contract=None, pool='main'):
    from .governance import _json, _now, _normalized, GENERATION_PROFILES, profile_count
    from datetime import datetime, timezone
    from .full_text import CORPUS_LOCK
    if not re.fullmatch('[0-9a-f]{64}', source_sha256 or '') or not source.strip() or not review_note.strip():
        raise ValueError('人工审定导入须记录文件SHA256、来源及人审说明')
    friend = contract == FRIEND_CONTRACT
    if pool not in {'main', 'backup'} or (pool == 'backup' and not friend):
        raise ValueError('备用池仅支持朋友同款 CSV 导入')
    backup = pool == 'backup'
    profile = ({'name': 'backup', 'positive_count': 4, 'ablation_count': 2, 'negative_count': 4, 'expected_count': 10}
               if backup else {'name': 'medium', **GENERATION_PROFILES['medium']})
    expected = profile['expected_count']
    prefix = 'B' if backup else 'Q'
    counts = {group: profile_count(profile, group) for group in ('positive', 'ablation', 'negative')}
    if ([c.get('coverage_slot') for c in candidates] != [f'{prefix}{i:02d}' for i in range(1, expected + 1)]
        or Counter(c.get('test_category') for c in candidates) != counts
        or len({_normalized(c.get('question', '')) for c in candidates}) != expected):
        raise ValueError(f'人工审定导入须为完整且无重复的{prefix}01–{prefix}{expected}，类别' + '/'.join(str(n) for n in counts.values()))
    if backup:
        slots = [c.get('replace_slot') for c in candidates]
        main_slots = {f'Q{i:02d}' for i in range(1, 51)}
        if any(slot not in main_slots for slot in slots) or len(set(slots)) != expected:
            raise ValueError('备用池须有互不重复的主卷替换槽位 Q01–Q50')
    with CORPUS_LOCK, store.connection() as connection:
        connection.execute('BEGIN IMMEDIATE')
        chunks = CorpusStore().chunks()
        if friend:
            from .business_topics import validate_import_groups
            candidates = inherit_business_scope(candidates)
            validate_import_groups(candidates, CorpusStore().index_dir.resolve())
            machine_checks = True
            for candidate in candidates:
                validate_friend_content(candidate, chunks)
        if machine_checks:
            from .golden_v2 import validate_golden_candidate
            prepared = []
            for candidate in candidates:
                candidate = {**candidate}
                # Negative reference examples are behavior guidance, not retrieval targets.
                if candidate['test_category'] == 'negative':
                    candidate.update(expected_response=candidate.get('expected_response') or candidate.get('reference_answer'),
                                     evidence=[], acceptable_evidence=[])
                validation = validate_golden_candidate(candidate, chunks)
                if not validation['valid']:
                    raise ValueError('机器检查导入 ' + candidate['coverage_slot'] + '：' + '；'.join(validation['blocking_errors']))
                candidate['validation'] = {key: value for key, value in validation.items() if key != 'normalized_candidate'}
                prepared.append(candidate)
            candidates = prepared
        for candidate in candidates:
            if not friend:
                validate_content(candidate, chunks)
        key = receipt_key(source_sha256 + (':' + FRIEND_CONTRACT if friend else ''), machine_checks=machine_checks)
        previous = store.business_import_receipt(key)
        if previous:
            raise ValueError('该人工审定文件已导入，请使用已有Generation Run')
        now = _now()
        serial = datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S%f')
        run_id = 'GGEN-CSV-' + serial
        ids, hashes = [], {}
        provenance = 'reviewed_csv_machine_checks' if machine_checks else 'reviewed_csv'
        legacy_type = 'v1_mini' if machine_checks else 'reviewed_csv'
        contract = FRIEND_CONTRACT if friend else 'reviewed-csv-machine-checks-v1' if machine_checks else CONTRACT
        for index, candidate in enumerate(sorted(candidates, key=lambda c: c['coverage_slot']), 1):
            question_id = f'CSV-{serial}-{index:02d}'
            raw = {**candidate, **({'golden_contract': FRIEND_CONTRACT} if friend else {}), 'id': question_id, 'source': provenance, 'generation_run_id': run_id,
                   'display_id': candidate['coverage_slot'], 'evaluation_group': candidate['test_category'],
                   'import_audit': {'source_sha256': source_sha256, 'source': source, 'review_note': review_note, 'imported_at': now}}
            if backup:
                raw['import_pool'] = pool
            item = {'id': question_id, 'question': raw['question'], 'reference_answer': raw.get('reference_answer'),
                    'evidence': raw.get('evidence', []), 'test_category': raw['test_category'], 'negative_subtype': raw.get('negative_subtype'),
                    'legacy_question_type': legacy_type, 'raw': raw}
            hashes[question_id] = store._quality_content(item)
            connection.execute('INSERT INTO questions (id,stage,legacy_question_type,test_category,negative_subtype,review_status,probe_status,qc_status,question,reference_answer,evidence_json,raw_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                (question_id, 'candidate', legacy_type, raw['test_category'], raw.get('negative_subtype'), 'human_review_pending',
                 'probe_pending', 'qc_pending', raw['question'], raw.get('reference_answer'), _json(item['evidence']), _json(raw), now, now))
            ids.append(question_id)
        fingerprint = manifest_identity(current_manifest())
        receipt = {'kind': contract, 'source_sha256': source_sha256, 'source': source, 'review_note': review_note,
                   'generation_run_id': run_id, 'question_ids': ids, 'content_hashes': hashes, 'corpus_fingerprint': fingerprint}
        connection.execute('INSERT INTO business_import_batches VALUES (?,?)', (key, _json(receipt)))
        connection.execute('INSERT INTO golden_generation_runs VALUES (?,?,?,?,?,?)',
            (run_id, _json(profile), contract, 'completed', _json(ids), now))
        connection.execute('INSERT INTO golden_generation_artifacts VALUES (?,?,?,?)',
            (run_id, _json([]), _json([]), _json({'status': 'passed', 'corpus_fingerprint': fingerprint,
              'reviewed_csv_receipt': key, 'content_hashes': hashes, 'quality_source': contract,
              **({'stop_on_technical_error': True} if machine_checks else {})})))
    return {'generation_run_id': run_id, 'question_ids': ids, 'source_sha256': source_sha256}


def validate_item(store, item, *, require_approval=False, chunks=None):
    from .read_view import read_once

    raw = item['raw']
    run_id = raw.get('generation_run_id')
    key_prefix = ('reviewed_import', store.database_path, run_id)
    run = read_once((*key_prefix, 'run'), lambda: store.generation_run(run_id, qualification=False))
    state = (run or {}).get('artifacts', {}).get('hard_validation', {})
    key = state.get('reviewed_csv_receipt')
    receipt = read_once((*key_prefix, 'receipt', key), lambda: store.business_import_receipt(key)) if key else None
    if (raw.get('source') != 'reviewed_csv' or item.get('stage') not in {'candidate','golden'} or not receipt or receipt.get('kind') != CONTRACT
        or receipt.get('generation_run_id') != run['id'] or run['status'] != 'completed'
        or run['profile'] != {'name':'medium', 'positive_count':20, 'ablation_count':10, 'negative_count':20, 'expected_count':50}
        or receipt.get('question_ids') != run['question_ids'] or len(run['question_ids']) != 50
        or receipt.get('source_sha256') != raw.get('import_audit', {}).get('source_sha256')
        or key != receipt_key(receipt['source_sha256']) or state.get('content_hashes') != receipt.get('content_hashes')
        or receipt.get('content_hashes', {}).get(item['id']) != store._quality_content(item)
        or receipt.get('corpus_fingerprint') != (fingerprint := manifest_identity(current_manifest()))
        or state.get('corpus_fingerprint') != receipt.get('corpus_fingerprint')):
        raise ValueError('人工审定导入凭据、题卷成员、内容或当前知识库已变化')
    revisions = read_once((*key_prefix, 'revisions'), lambda: store.revision_runs(run_id))
    if any(item['id'] in revision.get('question_ids', []) for revision in revisions
           if revision['status'] in {'queued','generating','validating','preview_ready','probing','qc','interrupted'}):
        raise ValueError('局部修订未完成，不能确认或冻结人工审定导入')
    validate_content({**raw, **item}, read_once((*key_prefix, 'chunks'), lambda: CorpusStore().chunks()) if chunks is None else chunks)
    with store.connection() as connection:
        identity = store._quality_identity(item, connection, corpus_fingerprint=fingerprint)
    event = next((e for e in store.review_history(item['id']) if e.get('gate') == 'dataset'), {})
    approved = (item['stage'] == 'golden' and item['review_status'] == 'approved'
                and event.get('decision') == 'dataset_confirmed' and event.get('qualification_source') == 'human_reviewed_csv'
                and event.get('quality_identity') == identity and bool(event.get('reason', '').strip())
                and bool(event.get('actor', '').strip()))
    if require_approval and not approved:
        raise ValueError('人工审定导入仍需完整题卷的显式人工确认')
    return {'identity': identity, 'approved': approved}
