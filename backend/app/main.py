from .corpus import manifest_identity, require_knowledge_binding
import csv
import io
import hashlib
import marshal
import json
import os
import sqlite3
import logging
import threading
import contextvars
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Query, Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.gzip import GZipMiddleware
from .read_cache import ReadCacheMiddleware
from fastapi.responses import Response, JSONResponse, FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from .ai_service import AiService
from . import business_import, rules, task_leases
from .corpus import CorpusStore, DOCUMENTS_DIR, UPLOADS_DIR, current_manifest
from .full_text import CORPUS_LOCK
from .corpus_management import ACTIVE_OPERATIONS, CorpusManager, require_consistent_switch
from .config import load_settings
from .evaluation import EvaluationRunner, gate_details
from .evaluation_contract import policy_current, VERSIONS, validate_business_judgment
from .evaluation_contract import CURRENT_JUDGE_PROMPT as BUSINESS_JUDGE_PROMPT
from .governance import GovernanceStore, GENERATION_PROFILES, monitoring_agent_progress
from .optimization import OptimizationAgent
from .workflow_engine import WorkflowEngine, recover_pending
from .diagnostics import diagnostic_view
from .diagnostic_categories import DIAGNOSTIC_CATEGORIES
from .product_diagnostics import product_diagnostics
from .policy import DEFAULT_PIPELINE_CONFIG, EXCLUDED_AUTOMATIC_PARAMETERS, FIXED_PIPELINE_PARAMETERS, qualification_description, require_gate_request_actor, search_space_contract, validate_candidate_config
from .telemetry import price_config
from .providers import DeepSeekProvider, ProviderIdentityError, ProviderTimeout, ProviderUnavailable
from .retrieval import RetrievalUnavailable


from .agent_coverage import plan_coverage, complete_coverage
from .knowledge_pipeline import AlibabaProvider
from .evaluation_stage import perform_stage
from .independent_case_review import independent_case_notes
from .read_view import read_view, evaluation_display, agent_round_display, round_display_text
from .display_summaries import register_routes as register_display_summary_routes

# Fingerprint loaded objects, not source files that may have changed under a live process.
EVALUATION_RUNTIME_CONTRACT = {**VERSIONS, 'judge_prompt_sha256':hashlib.sha256(BUSINESS_JUDGE_PROMPT.encode()).hexdigest(),
    'loaded_code_sha256':{name:hashlib.sha256(marshal.dumps(fn.__code__)).hexdigest() for name,fn in {
        'validator':validate_business_judgment, 'provider_parser':DeepSeekProvider._judge_business,
        'scorer':EvaluationRunner.score_execution, 'batch_runner':EvaluationRunner._execute_baseline,
        'diagnostic_view':diagnostic_view, 'agent_generate':OptimizationAgent.generate.__wrapped__, 'coverage_planner':plan_coverage, 'coverage_apply':complete_coverage, 'alibaba_transport':AlibabaProvider._post_request,
        'alibaba_request':AlibabaProvider._post,'provider_stage':perform_stage,
        'sandbox_resume_guard':GovernanceStore.validate_evaluation_resume,'sandbox_preflight':EvaluationRunner.candidate_resume_plan}.items()}}

app = FastAPI(title="RAG Evolution Demo API", version="0.1.0")
if DOCUMENTS_DIR.is_dir():
    app.mount("/documents", StaticFiles(directory=DOCUMENTS_DIR), name="documents")
app.mount("/uploads", StaticFiles(directory=UPLOADS_DIR, check_dir=False), name="uploads")
TRUSTED_ORIGINS = ["http://localhost:5174", "http://127.0.0.1:5174"]
app.add_middleware(CORSMiddleware, allow_origins=TRUSTED_ORIGINS, allow_methods=["*"], allow_headers=["*"], expose_headers=["X-Read-Version"])
provider_settings = load_settings()
corpus = CorpusStore()
corpus_switch = {'status': 'ready', 'error': None}
try:
    require_consistent_switch(corpus.index_dir, os.getenv("RAG_DEMO_DB_PATH") or None)
except (OSError, ValueError, RuntimeError, KeyError, sqlite3.Error) as error:
    corpus_switch = {'status': 'recovering', 'error': str(error)}
safe_start = os.getenv("RAG_SAFE_START", "1") == "1"
store = GovernanceStore(os.getenv("RAG_DEMO_DB_PATH") or None, migrate=not safe_start)
register_display_summary_routes(app, store.database_path)
app.add_middleware(ReadCacheMiddleware, database_path=store.database_path,
    dependencies=[corpus.index_dir, DOCUMENTS_DIR, UPLOADS_DIR,
                  store.database_path.parent / 'corpus_operations', store.database_path.parent / 'corpus_state.json',
                  Path(__file__).resolve().parents[2] / '.env'])
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=3)
ai_service = AiService(store, corpus, DeepSeekProvider(provider_settings), os.getenv("RAG_FORCE_MOCK") == "1")
corpus_manager = CorpusManager(ai_service.retriever, knowledge_pipeline=True, on_knowledge_activated=lambda operation_id: start_knowledge_golden(operation_id))
if not safe_start:
    store.interrupt_revision_runs()
    store.interrupt_generation_runs()
    store.interrupt_evaluation_runs()
    store.interrupt_agent_generations()


_recovery_stop=threading.Event()


@app.middleware('http')
async def protect_corpus_binding(request, call_next):
    if (corpus_switch['status'] in {'recovering', 'blocked'} and request.method in {'POST', 'PUT', 'PATCH', 'DELETE'}
            and request.url.path != '/api/knowledge/repair'):
        return JSONResponse(status_code=503, content={'detail': {**corpus_switch, 'message': corpus_switch['error']}})
    return await call_next(request)


def recover_authorized_evaluations():
    from .optimization_cycle import cycle_occupied

    def recover(run_id):
        try:
            EvaluationRunner(store, ai_service).recover_run(run_id)
        except Exception:
            logging.exception('Evaluation recovery failed: %s', run_id)

    for run in store.evaluation_runs(authorized_only=True):
        auto = run['result'].get('auto_recovery', {})
        if run['result'].get('stop_request'):
            store.request_evaluation_stop(run['id'])
            continue
        if auto.get('state') == 'blocked' and run['status'] not in task_leases.ACTIVE_STATES:
            continue
        with store.connection() as connection:
            if task_leases.evaluation_active(connection, run):
                continue
        candidate_id = run['config'].get('candidate_id')
        if candidate_id:
            candidate = store.candidate(candidate_id)
            if candidate:
                experiment = store.experiment(candidate['experiment_id'], light=True)
                cycle = (experiment or {}).get('result', {}).get('optimization_cycle') or {}
                if cycle.get('stop_request') or cycle.get('status') in task_leases.ACTIVE_STATES or cycle_occupied(store, experiment):
                    continue
        threading.Thread(target=recover, args=(run['id'],), daemon=True).start()


@app.on_event('startup')
def start_recovery_monitor():
    _recovery_stop.clear()
    def monitor():
        global corpus_switch
        retention_due=not safe_start
        had_jobs=False
        while not _recovery_stop.is_set():
            try:
                if not ai_service.force_mock and (corpus_manager.recover_pending() or corpus_manager.active()):
                    _recovery_stop.wait(5)
                    continue
                if corpus_switch['status'] == 'recovering':
                    repair = corpus_manager.repair_switch(store.database_path)
                    if repair['status'] != 'recovering':
                        corpus_switch = repair
                if corpus_switch['status'] in {'recovering', 'blocked'}:
                    _recovery_stop.wait(5)
                    continue
                from .history import has_active_jobs, prune_history
                with store.connection() as connection:active=has_active_jobs(connection)
                active=active or followup_jobs.has_active()
                if had_jobs and not active and not safe_start:retention_due=True
                if retention_due and not active:
                    prune_history(store);retention_due=False
                had_jobs=active
                recover_authorized_evaluations()
                from .baseline_chain import advance_chain
                advance_chain(store,ai_service)
                from .optimization_cycle import recover_agent_generations
                recover_pending(store, ai_service)
                recover_agent_generations(store,ai_service)
                from .paid_schedule import recover_scheduled_composites
                recover_scheduled_composites(store,ai_service.provider, runtime=ai_service)
                from .evidence_resolver import recover_diagnostic_batches
                recover_diagnostic_batches(store,ai_service)
                followup_jobs.recover()
                recover_golden_jobs()
            except Exception:logging.exception('Background recovery monitor unavailable')
            _recovery_stop.wait(5)
    threading.Thread(target=monitor,daemon=True).start()


@app.on_event('shutdown')
def stop_recovery_monitor():
    _recovery_stop.set()


@app.exception_handler(RetrievalUnavailable)
async def retrieval_unavailable(_request: Request, error: RetrievalUnavailable):
    return JSONResponse(status_code=503, content={'detail': {**error.detail, 'message': str(error)}})


class PreviewRequest(BaseModel):
    question: str = Field(strict=True, min_length=1, max_length=1000)

    @field_validator("question")
    @classmethod
    def non_blank_question(cls, value):
        if not value.strip():
            raise ValueError("Question is required")
        return value.strip()


class SchemePreviewRequest(PreviewRequest):
    scheme_id: str = Field(strict=True, min_length=1, max_length=120)


class ReviewRequest(BaseModel):
    decision: str = Field(pattern="^(approved|rejected|needs_revision)$")
    actor: str = Field(default="local_user", min_length=1, max_length=80)
    reason: str | None = Field(default=None, max_length=2000)
    tags: list[str] = Field(default_factory=list, max_length=8)
    accept_qc_p0: bool = False


class RevisionRequest(BaseModel):
    mode: Literal["manual_edit", "ai_regenerate"]
    reason: str = Field(min_length=1, max_length=2000)
    paired: bool = False
    changes: dict[str, dict] = Field(default_factory=dict)
    tags: list[str] = Field(default_factory=list, max_length=8)
    replacement: bool = False
    actor: str = Field(default='local_user', min_length=1, max_length=80)


class RevisionDraftEditRequest(BaseModel):
    changes: dict[str, dict]
    expected_hashes: dict[str, str]


class RevisionDraftRegenerateRequest(BaseModel):
    question_id: str
    expected_hash: str
    material_mode: Literal["retain", "reselect"] = "retain"
    reason: str | None = Field(default=None, max_length=2000)
    tags: list[str] | None = Field(default=None, max_length=8)
    manual_chunk_ids: list[str] | None = None


class QuestionUpdateRequest(BaseModel):
    question: str = Field(strict=True, min_length=1, max_length=1000)
    reference_answer: str | None = Field(default=None, max_length=4000)
    evidence: list[dict] = Field(default_factory=list)
    actor: str = Field(default="local_user", min_length=1, max_length=80)


class MonitoringEventRequest(BaseModel):
    question: str = Field(strict=True, min_length=1, max_length=1000)
    answer: str = Field(strict=True, min_length=1, max_length=8000)
    bad_case: bool
    severity: str = Field(pattern="^(ordinary|critical)$")
    determinable: bool = True


class MonitoringAssessmentRequest(BaseModel):
    label: Literal["correct", "minor_issue", "incorrect", "unsafe_answer"] | None = None
    reason: str | None = Field(default=None, max_length=2000)
    bad_case: bool
    severity: str = Field(pattern="^(ordinary|critical)$")


class PreauthorizedReviewAudit(BaseModel):
    authorized_by: str = Field(min_length=1, max_length=80)
    executed_by: str = Field(min_length=1, max_length=80)
    review_method: Literal["预授权代确认"]


class BatchReviewRequest(BaseModel):
    question_ids: list[str] = Field(min_length=1)
    actor: str = Field(default="local_user", min_length=1, max_length=80)
    confirmed_manual_review: bool = False
    reason: str | None = None
    review_notes: dict[str, str] = Field(default_factory=dict)
    review_audit: PreauthorizedReviewAudit | None = None


class ReviewedImportRequest(BaseModel):
    candidates: list[dict] = Field(min_length=50, max_length=50)
    source_sha256: str = Field(pattern='^[0-9a-f]{64}$')
    source: str = Field(min_length=1)
    review_note: str = Field(min_length=1)
    machine_checks: bool = False


class OwnerDelegatedReviewRequest(BaseModel):
    generation_run_id: str
    authorization_id: str | None = None
    reviews: list[dict] = Field(min_length=50,max_length=50)


class ExperimentRequest(BaseModel):
    trigger_id: str | None = None
    decision_contract_version: Literal['126c', '127a', '128a'] | None = None


class DelegatedGateReview(BaseModel):
    claude: str = Field(min_length=1, max_length=1000)
    gpt: str = Field(min_length=1, max_length=1000)


class RecommendationRequest(BaseModel):
    candidate_id: str = Field(min_length=1, max_length=120)
    actor: str = Field(default="local_user", min_length=1, max_length=80)
    delegated_review: DelegatedGateReview | None = None


class PublishRequest(ReviewRequest):
    delegated_review: DelegatedGateReview | None = None


class AliasRequest(BaseModel):
    alias: str = Field(min_length=1, max_length=120)
    canonical: str = Field(min_length=1, max_length=120)
    actor: str = Field(default="local_user", min_length=1, max_length=80)


class GenerationRequest(BaseModel):
    plan_id: str | None = None
    profile: Literal["mini", "medium", "full"] = "mini"
    strategy: Literal["evidence_v1", "business_v2"] = "evidence_v1"


def require_trusted_origin(request: Request):
    origin = request.headers.get("origin")
    if origin is not None and origin not in TRUSTED_ORIGINS:
        raise HTTPException(status_code=403, detail="Untrusted Origin")


def light_value(value):
    """List projection only; full audit/detail endpoints keep persisted payloads."""
    if isinstance(value, list):return [light_value(item) for item in value]
    if isinstance(value, dict):
        return {key:light_value(item) for key,item in value.items() if not key.endswith('_json') and key not in {'checkpoints','all_bad_case_audit','target_reference_map','target_diagnosis','comparison'}}
    return value


@app.get("/api/overview")
@evaluation_display
@read_view()
def overview(light: bool = False):
    summary = store.dataset_summary()
    production = store.active_production()
    identity = store.current_baseline_identity()
    baseline = store.evaluation_run(identity["current_baseline_id"], light=light) if identity["current_baseline_id"] else None
    if baseline:
        from .agent_inputs import baseline_review_summary
        baseline = {**baseline, 'review_summary': baseline_review_summary(baseline)}
    triggers = store.optimization_triggers()
    knowledge_state = knowledge()
    if light:
        knowledge_state = {**knowledge_state, 'index':{key:value for key,value in knowledge_state['index'].items() if key!='coverage'},
            'coverage':{'profile':knowledge_state['coverage']['profile']} if knowledge_state.get('coverage') else None, 'sample_children':[]}
    return {"judge_rules": rules.JUDGE, "generation_profiles": GENERATION_PROFILES, "data_source": "real", "production": production, "dataset": summary, "latest_evaluation": baseline, "knowledge": knowledge_state, **identity, "monitoring": {"events": len(store.monitoring_events()), "pending_triggers": sum(item["status"] == "pending_human_confirm" for item in triggers)}}


@app.get("/api/workspace")
def workspace():
    documents = corpus.documents()
    state = corpus_manager.state()
    identity = store.current_baseline_identity()
    stale = identity["requires_new_golden"]
    return {"generation_profiles": GENERATION_PROFILES, "name": "机器人智能问答评测与优化 Agent", "environment": "Production Baseline", "document_count": len(documents), "chunk_count": sum(item["chunks"] for item in documents), "active_version": (store.active_production() or {}).get("id"), "corpus_changed_at": state.get("changed_at"), "requires_new_golden": stale, "requires_new_baseline": not stale and identity["current_baseline_id"] is None, **identity}


def require_current_baseline(run_id: str | None = None):
    try:
        return store.require_current_baseline(run_id)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


def _full_coverage(identity, fallback):
    with store.connection() as connection:
        previews = connection.execute('SELECT plan_json FROM coverage_plan_previews ORDER BY created_at DESC').fetchall()
    for preview in previews:
        plan = json.loads(preview['plan_json'])
        if plan['corpus_fingerprint'] == identity and plan['profile'] == {'name': 'full', **GENERATION_PROFILES['full']}:
            return plan
    return fallback


@app.get('/api/knowledge')
def knowledge():
    with CORPUS_LOCK:
        from .knowledge_pipeline import CONFIG, provider_status
        index = corpus.index_info()
        manifest_path = corpus.index_dir/'manifest.json'
        manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
        coverage = _full_coverage(index.get('knowledge_identity'), index.get('coverage'))
        from .read_view import semantic_coverage
        coverage=semantic_coverage(coverage,corpus.chunks()) if coverage else None
        index={**index,'coverage':coverage}
        fresh = manifest.get('sources') == current_manifest()['sources']
        operations = [corpus_manager.operation(p.stem) for p in (corpus_manager.data_dir/'corpus_operations').glob('*.json')]
        operation = next(iter(sorted((o for o in operations if o), key=lambda o: o['id'].rsplit('-', 1)[-1], reverse=True)), None)
        updating = bool(operation and operation['status'] in ACTIVE_OPERATIONS) or corpus_switch['status'] == 'recovering'
        if updating or not fresh or corpus_switch['status'] == 'blocked': coverage = None
        documents = corpus.documents()
        return {'target_config': index.get('knowledge_config') or CONFIG, 'providers': provider_status(), 'index': index,
                'identity': index.get('knowledge_identity'), 'legacy': not bool(index.get('knowledge_identity')),
                'documents': len(documents), 'pages': sum(d.get('pages') or 0 for d in documents),
                'coverage': coverage, 'coverage_plan_id': coverage.get('plan_id') if coverage else None, 'coverage_status': 'calculating' if updating else 'ready' if coverage else 'pending',
                'operation': operation, 'corpus_switch': corpus_switch, 'sample_children': corpus.chunks()[:3] if index.get('knowledge_identity') else []}


@app.get('/api/knowledge/topics')
def knowledge_topics():
    from .business_topics import topic_coverage
    with CORPUS_LOCK:
        return topic_coverage(corpus.index_dir.resolve(), store.database_path)


@app.get('/api/knowledge/chunk-diagnostics')
def knowledge_chunk_diagnostics():
    from .knowledge_browser import chunk_diagnostics
    with CORPUS_LOCK:
        return chunk_diagnostics(corpus)


@app.get('/api/knowledge/chunk-browser')
def knowledge_chunk_browser():
    from .knowledge_browser import chunk_browser
    with CORPUS_LOCK:
        return chunk_browser(corpus, store)


@app.get('/api/knowledge/clusters/{cluster_id}')
def knowledge_cluster(cluster_id: str):
    with CORPUS_LOCK:
        state = knowledge(); plan = state['coverage']
        if not plan: raise HTTPException(status_code=409, detail='知识主题覆盖待更新')
        cluster = next((c for c in plan['clusters'] if c['cluster_id'] == cluster_id), None)
        if cluster is None: raise HTTPException(status_code=404, detail='Cluster not found')
        chunks = {c['chunk_id']: c for c in corpus.chunks()}
        from .knowledge_browser import chunk_browser, cluster_browser
        browser = cluster_browser(cluster, chunk_browser(corpus, store))
        return {**cluster, **browser, 'identity': state['identity'], 'coverage_plan_id': plan['plan_id'], 'initial_k': plan['initial_k'], 'merge_mapping': plan['merge_mapping'],
                'source_documents': sorted({chunks[key]['document_name'] for key in cluster['chunk_ids']}),
                'representative_children': [chunks[key] for key in cluster['representative_chunk_ids']],
                'slots': [s for s in plan['slots'] if s['topic_cluster'] == cluster_id]}


@app.get('/api/knowledge/slots/{slot_id}')
def knowledge_slot(slot_id: str):
    with CORPUS_LOCK:
        state = knowledge(); plan = state['coverage']
        if not plan: raise HTTPException(status_code=409, detail='知识主题覆盖待更新')
        slot = next((s for s in plan['slots'] if s['slot_id'] == slot_id), None)
        if slot is None: raise HTTPException(status_code=404, detail='Slot not found')
        chunks = {c['chunk_id']: c for c in corpus.chunks()}
        return {**slot, 'identity': state['identity'], 'coverage_plan_id': plan['plan_id'], 'material_children': [chunks[key] for key in slot['material_chunk_ids']], 'golden_candidates': [{key: q.get(key) for key in ('id', 'question', 'reference_answer', 'evidence', 'probe_status', 'qc_status', 'review_status')} for q in store.questions() if q.get('raw', {}).get('plan_id') == plan['plan_id'] and q.get('raw', {}).get('coverage_slot') == slot_id]}


def start_knowledge_golden(operation_id):
    """Continue real Full construction only; the existing workflow ends at Human Gate 1."""
    # 2026-11-18：题卷由总指挥亲自出（规则总表一.4a），换知识库后不自动付费生成题目；.env 设 RAG_SKIP_AUTO_GOLDEN=1 时跳过。
    from .config import load_values
    if (os.getenv('RAG_SKIP_AUTO_GOLDEN') or load_values().get('RAG_SKIP_AUTO_GOLDEN')) == '1':
        return None
    if not ai_service.live_enabled: raise ProviderUnavailable('DeepSeek missing; Corpus preserved, Golden not run')
    with CORPUS_LOCK:
        path = corpus.index_dir / 'coverage.json'
        identity = manifest_identity(current_manifest())
        plan = _full_coverage(identity, json.loads(path.read_text()) if path.is_file() else {})
        if plan.get('corpus_fingerprint') != identity:
            raise ValueError('Current Knowledge Coverage unavailable')
        from .read_view import semantic_coverage
        plan = semantic_coverage(plan, corpus.chunks())
        from .governance import _json
        with store.connection() as connection:
            connection.execute('INSERT OR IGNORE INTO coverage_plan_previews (id, plan_json, created_at) VALUES (?, ?, ?)', (plan['plan_id'], _json(plan), plan['created_at']))
        return store.start_generation_run(ai_service.model, 'full', coverage_plan=plan, corpus_operation_id=operation_id)


@app.post('/api/knowledge/repair', dependencies=[Depends(require_trusted_origin)])
def repair_knowledge():
    global corpus_switch
    repair = corpus_manager.repair_switch(store.database_path)
    if repair['status'] != 'recovering':
        corpus_switch = repair
    if repair['status'] in {'blocked', 'recovering'}:
        raise HTTPException(status_code=409, detail={**repair, 'message': repair['error']})
    return repair


@app.post('/api/knowledge/rebuild', status_code=202, dependencies=[Depends(require_trusted_origin)])
def rebuild_knowledge():
    require_idle_corpus()
    try: return corpus_manager.start('rebuild')
    except ValueError as error: raise HTTPException(status_code=409, detail=str(error)) from error


@app.get("/api/documents")
def documents():
    return corpus.documents()


def require_idle_corpus():
    running_generation = any(item["status"] in {"queued", "coverage", "generating", "validation", "probing", "qc"} for item in store.generation_runs())
    running_revision = any(item["status"] in {"queued", "generating", "validating", "probing", "qc"} for item in store.revision_runs())
    running_evaluation = any(item["status"] == "running" for item in store.evaluation_runs())
    if running_generation or running_revision or running_evaluation:
        raise HTTPException(status_code=409, detail="当前有 Generation、Revision 或 Evaluation 正在运行，请结束后再修改 Corpus")


@app.post("/api/documents", status_code=202, dependencies=[Depends(require_trusted_origin)])
async def upload_document(request: Request, filename: str):
    require_idle_corpus()
    if request.headers.get("content-type", "").split(";")[0] != "application/pdf" or int(request.headers.get("content-length", "0") or 0) > 50 * 1024 * 1024:
        raise HTTPException(status_code=415, detail="请选择不超过 50 MB 的 PDF")
    data = await request.body()
    if not data.startswith(b"%PDF-") or len(data) > 50 * 1024 * 1024:
        raise HTTPException(status_code=422, detail="PDF 文件无效或超过 50 MB")
    try:
        return corpus_manager.start("upload", filename=filename, data=data)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.get("/api/corpus-operations/{operation_id}")
def corpus_operation(operation_id: str):
    result = corpus_manager.operation(operation_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Operation not found")
    return result


@app.delete("/api/documents/{document_id}", status_code=202, dependencies=[Depends(require_trusted_origin)])
def delete_document(document_id: str):
    require_idle_corpus()
    if not any(item["id"] == document_id for item in corpus.documents()):
        raise HTTPException(status_code=404, detail="Document not found")
    try:
        return corpus_manager.start("delete", document_id=document_id)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.get("/api/documents/{document_id}")
def document_detail(document_id: str):
    with CORPUS_LOCK:
        result = corpus.detail(document_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Document not found")
    return result


@app.get("/api/dataset")
def dataset(light: bool = False):
    rows = store.working_pool_rows()
    return [{key:value for key,value in row.items() if key not in {'quality_audit','question'}} for row in rows] if light else [store.question(row['id']) for row in rows]


@app.get("/api/governance/summary")
def governance_summary():
    return store.dataset_summary()


@app.get("/api/governance/questions")
def governance_questions(stage: str | None = None):
    return store.questions(stage)


class PoolRunRequest(BaseModel):
    plan_id: str | None = None
    profile: Literal['mini', 'medium', 'full']
    question_ids: list[str] = Field(min_length=1, max_length=max(profile['expected_count'] for profile in GENERATION_PROFILES.values()))


@app.post('/api/governance/coverage-preview', dependencies=[Depends(require_trusted_origin)])
def coverage_preview(payload: GenerationRequest):
    try:
        with CORPUS_LOCK:
            chunks = corpus.chunks()
            return store.coverage_preview(payload.profile, chunks, ai_service._indexed_embeddings(chunks))
    except (ValueError, ProviderUnavailable) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


def current_coverage_plan(profile, plan_id):
    with CORPUS_LOCK:
        chunks = corpus.chunks()
        return store.resolve_coverage_plan(profile, chunks, plan_id, ai_service._indexed_embeddings(chunks))


@app.post('/api/governance/generation-runs/from-pool/preview', dependencies=[Depends(require_trusted_origin)])
def preview_pool_run(payload: PoolRunRequest):
    try:
        with CORPUS_LOCK:
            plan = current_coverage_plan(payload.profile, payload.plan_id)
            return store.preview_pool_run(payload.profile, payload.question_ids, corpus.chunks(), plan['plan_id'])
    except (ValueError, KeyError, ProviderUnavailable) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post('/api/governance/generation-runs/from-pool/autofill', dependencies=[Depends(require_trusted_origin)])
def autofill_pool_run(payload: PoolRunRequest):
    try:
        with CORPUS_LOCK:
            plan = current_coverage_plan(payload.profile, payload.plan_id)
            return store.autofill_pool_run(payload.profile, payload.question_ids, corpus.chunks(), plan['plan_id'])
    except (ValueError, KeyError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.get('/api/governance/import-template')
def import_template(format: Literal['csv', 'xlsx'] = 'xlsx'):
    content, media_type = business_import.template(format)
    return Response(content, media_type=media_type, headers={'Content-Disposition': f'attachment; filename="golden-business-template.{format}"'})


@app.post('/api/governance/imports', dependencies=[Depends(require_trusted_origin)])
async def import_candidates(request: Request, filename: str, confirm: bool = False, allow_partial: bool = False, preview_hash: str | None = None):
    try:
        data = bytearray()
        async for part in request.stream():
            data.extend(part)
            if len(data) > 10 * 1024 * 1024:
                raise ValueError("文件超过 10 MB")
        content = bytes(data)
        file_hash = hashlib.sha256(content).hexdigest()
        if confirm and preview_hash and preview_hash != file_hash:
            raise ValueError('文件已变化，请重新预览')
        receipt = store.business_import_receipt(file_hash) if confirm else None
        if receipt: return {**receipt, 'replayed': True, 'created_count': 0}
        with CORPUS_LOCK:
            receipt = store.business_import_receipt(file_hash) if confirm else None
            if receipt: return {**receipt, 'replayed': True, 'created_count': 0}
            plan = current_coverage_plan('mini', None)
            result = business_import.parse_import(content, Path(filename).name, corpus.chunks(), store.questions(), plan)
            if confirm:
                if result['error_count'] and not allow_partial or not result['valid_rows']:
                    raise ValueError('请先修正全部错误，再确认导入')
                result['question_ids'] = store.save_business_candidates(result['valid_rows'], Path(filename).name, result['file_hash'], [row for row in result['rows'] if row['errors']])
                result['imported_count'] = len(result['question_ids'])
                result['created_count'] = result['imported_count']
        return result
    except (ValueError, UnicodeError, OSError, ProviderUnavailable) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post('/api/governance/generation-runs/from-pool', dependencies=[Depends(require_trusted_origin)], status_code=201)
def create_pool_run(payload: PoolRunRequest):
    try:
        with CORPUS_LOCK:
            plan = current_coverage_plan(payload.profile, payload.plan_id)
            return store.create_pool_run(payload.profile, payload.question_ids, corpus.chunks(), plan['plan_id'])
    except (ValueError, KeyError, ProviderUnavailable) as error:
        raise HTTPException(status_code=422, detail=json.loads(str(error)) if str(error).startswith('{') else str(error)) from error


@app.get("/api/governance/generation-runs/{run_id}/naturalness-audit")
def naturalness_audit(run_id: str):
    run = store.generation_run(run_id, qualification=False)
    if not run:
        raise HTTPException(status_code=404, detail="Generation run not found")
    from .business_golden import dataset_quality_audit
    rows = [{**row, 'raw':store.question(row['id']).get('raw', row['raw'])} for row in store.candidate_rows(run['question_ids'])]
    before = [store.question(row['raw']['replaces_question_id']) for row in rows if row['raw'].get('replaces_question_id')]
    return dataset_quality_audit(rows, before)


@app.get("/api/governance/candidates")
@read_view()
def candidate_list(run_id: str | None = None, offset: int = Query(0, ge=0), limit: int = Query(30, ge=1, le=100), source: str = "all", group: str = "all", construction: str = "all", search: str = "", status: str = "all"):
    run = store.generation_run(run_id, qualification=False, include_checkpoints=False) if run_id else None
    if run_id and run is None:
        raise HTTPException(status_code=404, detail="Generation run not found")
    rows = store.candidate_rows(run['question_ids']) if run else store.working_pool_rows()
    from .golden_read import project_question_rows
    rows = project_question_rows(store, rows)
    summary = {'total':len(rows), 'ai':sum(row['raw'].get('source') not in {'business_import','reviewed_csv'} for row in rows), 'business':sum(row['raw'].get('source')=='business_import' for row in rows),
        'reviewed_csv':sum(row['raw'].get('source')=='reviewed_csv' for row in rows),
        'machine_qualified':sum(row['raw'].get('source')!='reviewed_csv' and row['qualification_status'] in {'machine_qualified','human_approved','owner_delegated_approved'} for row in rows),
        'needs_processing':sum(row['qualification_status']=='needs_human_review' and row['probe_status']!='probe_pending' and row['qc_status']!='qc_pending' for row in rows),
        'pending_checks':sum(row['qualification_status']=='needs_human_review' and (row['probe_status']=='probe_pending' or row['qc_status']=='qc_pending') for row in rows)}
    types = sorted({row['construction_type'] for row in rows if row['construction_type']})
    candidate_index = [{key:row[key] for key in ('id','stage','review_status','probe_status','qc_status','test_category','raw','slot','topic_cluster','qualification_status','qualification_source','attention_reasons','attention_categories','probe','qc','knowledge_topic','source_summary','scoring_summary','baseline_result')} for row in rows] if run else []
    version_rows = rows
    risks = any(row['qualification_status']=='needs_human_review' for row in rows)
    rows = [row for row in rows if (status=='all' or status=='attention' and (row['qualification_status']=='needs_human_review' or not risks) or status=='machine' and row['qualification_status'] in {'machine_qualified','owner_delegated_approved'} or status=='usable' and row['qualification_status'] in {'machine_qualified','human_approved','owner_delegated_approved'} or status=='govern' and row['qualification_status']=='needs_human_review') and (source=='all' or (row['raw'].get('source') or 'ai_generated')==source) and (group=='all' or row['test_category']==group) and (construction=='all' or row['construction_type']==construction) and search.lower() in row['question'].lower()]
    version = hashlib.sha256(json.dumps([(row['id'],row['updated_at'],row['qualification_status'],row['attention_reasons'],row['quality_audit'],row['probe'],row['qc'],row['baseline_result']) for row in version_rows],sort_keys=True).encode()).hexdigest()
    return {'rows':[{key:value for key,value in row.items() if key!='quality_audit'} for row in rows[offset:offset+limit]], 'candidate_index':candidate_index, 'total':len(rows), 'summary':summary, 'construction_types':types, 'data_version':version, 'corpus_fingerprint':manifest_identity(current_manifest()), 'generation_run_id':run_id, 'profile':run['profile'] if run else None}


@app.get("/api/governance/questions/{question_id}")
def candidate_detail(question_id: str):
    try:
        item = store.question(question_id)
        run_id = item['raw'].get('generation_run_id')
        if run_id and question_id in (store.generation_run(run_id, qualification=False) or {}).get('question_ids', []):
            return store.generation_review(run_id, corpus.chunks(), allow_partial=True, question_id=question_id)['questions'][0]
        return {**item,'probe_history':store.probe_history(question_id),'qc_history':store.qc_history(question_id),'revision_history':store.revision_history(question_id)}
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Candidate not found") from error


@app.get("/api/governance/generation-runs")
def generation_runs(light: bool = False):
    if not light:
        return store.generation_runs()
    current = store.working_generation_run()
    if current:
        with store.connection() as connection:
            frozen=connection.execute("SELECT 1 FROM dataset_versions WHERE status='approved' AND json_extract(snapshot_json,'$.generation_run_id')=? LIMIT 1",(current['id'],)).fetchone()
        if frozen or current['status'] in {'queued','coverage','generating','validation','probing','qc'}:
            from .read_view import generation_progress
            return [generation_progress(store,current['id'],include_plan=True)]
    runs = [store.generation_run(current['id'])] if current else []
    result = []
    for run in runs[:1]:
        audit = run['artifacts']['hard_validation']
        frozen = audit.get('frozen_plan')
        if frozen:
            frozen = {**frozen, 'clusters':[{key:value for key,value in cluster.items() if key not in {'centroid','center','embedding'}} for cluster in frozen['clusters']]}
        result.append({**{key:run[key] for key in ('id','status','profile','question_ids','created_at','human_gate')}, 'operation_progress':run.get('operation_progress'),
            'artifacts':{'slot_audit':{}, 'question_plan':[], 'coverage_plan':[{'slot':slot.get('slot')} for slot in run['artifacts'].get('coverage_plan',[])],
                'hard_validation':{**{key:value for key,value in audit.items() if key in {'corpus_fingerprint','slot_persistence_v1','progress','quality_rerun'}}, 'frozen_plan':frozen}}})
    return result


@app.get("/api/governance/generation-runs/{run_id}")
def generation_run_status(run_id: str, light: bool = False):
    if light:
        from .read_view import generation_progress
        result=generation_progress(store,run_id)
    else:
        result = store.generation_run(run_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Generation run not found")
    return result


@app.get("/api/governance/generation-runs/{run_id}/questions")
def generation_run_questions(run_id: str):
    try:
        return store.generation_review(run_id, corpus.chunks(), allow_partial=True)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Generation run not found") from error
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.get("/api/governance/generation-runs/{run_id}/export")
def export_generation_run(run_id: str, format: Literal["json", "csv", "markdown"] = "markdown"):
    try:
        review = store.generation_review(run_id, corpus.chunks())
    except KeyError:
        raise HTTPException(status_code=404, detail="Generation run not found")
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    extension = {"json": "json", "csv": "csv", "markdown": "md"}[format]
    headers = {"Content-Disposition": f'attachment; filename="golden_candidate_{run_id}.{extension}"', "Cache-Control": "no-store"}
    if format == "json":
        return Response(json.dumps(review, ensure_ascii=False), media_type="application/json; charset=utf-8", headers=headers)
    if format == "csv":
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(["id", "test_category", "question", "reference_answer", "document", "page", "chunk_ids", "probe_score", "probe_status", "qc_score", "qc_status", "review_status"])
        for item in review["questions"]:
            chunks = [chunk for evidence in item["evidence_details"] for chunk in evidence["chunks"]]
            values = [item["id"], item["test_category"], item["question"], item["reference_answer"], "; ".join(dict.fromkeys(chunk["document_name"] or "当前索引未匹配" for chunk in chunks)), "; ".join(dict.fromkeys(f'{chunk["page_start"]}–{chunk["page_end"]}' for chunk in chunks if chunk["page_start"] is not None)), json.dumps([chunk["chunk_id"] for chunk in chunks], ensure_ascii=False), item["probe"]["score"] if item["probe"] else None, item["probe_status"], item["qc"]["score"] if item["qc"] else None, item["qc_status"], item["review_status"]]
            writer.writerow(["'" + str(value) if str(value).lstrip().startswith(("=", "+", "-", "@", "\t", "\r")) else value for value in values])
        return Response("\ufeff" + output.getvalue(), media_type="text/csv; charset=utf-8", headers=headers)
    profile_name = (store.generation_run(run_id) or {}).get("profile", {}).get("name", "mini").title()
    lines = [f'# V1.3 {profile_name} Candidate · {run_id}', ""]
    for item in review["questions"]:
        lines += [f'## {item["slot"]}', "", f'ID: {item["id"]}', f'类型: {item["test_category"]}', f'属性 / 负向行为: {item["raw"].get("ablation_attribute") or item["raw"].get("expected_behavior") or "—"}', f'问题: {item["question"]}', "", f'参考答案: {item["reference_answer"] or "不适用（负向题）"}', "", "Evidence:"]
        if not item["evidence_details"]:
            lines.append("- 无引用证据（负向边界题）")
        for evidence in item["evidence_details"]:
            for chunk in evidence["chunks"]:
                lines += [f'- Document: {chunk["document_name"] or "当前索引未匹配"}', f'  Section: {chunk["section_path"] or "—"}', f'  Page: {chunk["page_start"] or "—"}–{chunk["page_end"] or "—"}', f'  Chunk ID: {chunk["chunk_id"]}', f'  Evidence Text: {chunk["chunk_text"] or "当前索引未匹配"}']
            lines.append(f'  Evidence Key Points: {"；".join(evidence.get("evidence_key_points", [])) or "—"}')
        probe, qc = item["probe"] or {}, item["qc"] or {}
        lines += ["", "Probe:", f'- Score: {probe.get("score", "未运行")} / {probe.get("threshold") if probe.get("threshold") is not None else "不作为审批阈值"}', f'- Status: {item["probe_status"]}', f'- Classification: {probe.get("probe_details", {}).get("classification", "—")}', f'- Reason: {probe.get("reason", "—")}', "", "QC:", f'- Score: {qc.get("score", "未运行")} / {qc.get("threshold") if qc.get("threshold") is not None else "不作为审批阈值"}', f'- Status: {item["qc_status"]}', f'- Priority: {qc.get("priority", "—")}', f'- Reason: {qc.get("reason", "—")}', f'- Issues: {"；".join(qc.get("issues", [])) or "—"}', "", "Human Review:", f'- Status: {item["review_status"]}', ""]
        if item["revision_history"]:
            lines += ["Revision History:"]
            for revision in item["revision_history"]:
                lines += [f'- {revision["id"]} · {revision["status"]} · v{revision.get("version_from", {}).get(item["id"], 1)} → v{revision.get("version_to", {}).get(item["id"], "—")} · 原因：{revision["reason"]}']
                if item["id"] in revision.get("drafts", {}):
                    before, after = revision["before"][item["id"]], revision["drafts"][item["id"]]
                    lines += [f'  原问题：{before["question"]}', f'  新问题：{after["question"]}', f'  原参考答案：{before["reference_answer"] or "—"}', f'  新参考答案：{after["reference_answer"] or "—"}', f'  变更字段：{"、".join(revision.get("changed_fields", {}).get(item["id"], [])) or "草案未应用"}']
            lines.append("")
    return Response("\n".join(lines), media_type="text/markdown; charset=utf-8", headers=headers)


@app.get("/api/governance/snapshots")
def governance_snapshots(light: bool = False):
    return store.dataset_snapshots(light=light)


@app.get("/api/governance/frozen-paper/{snapshot_id}")
@read_view()
def governance_frozen_paper(snapshot_id: str):
    from .golden_read import frozen_paper_view
    view = frozen_paper_view(store, snapshot_id)
    if view is None:
        raise HTTPException(status_code=404, detail="冻结题卷不存在")
    return view


@app.get("/api/governance/recent-candidates")
@read_view()
def governance_recent_candidates():
    from .golden_read import recent_candidates
    return recent_candidates(store)


@app.post("/api/governance/aliases", status_code=201, dependencies=[Depends(require_trusted_origin)])
def approve_alias(payload: AliasRequest):
    try:
        return store.approve_alias(payload.alias, payload.canonical, payload.actor)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/api/governance/generate-mini", status_code=202, dependencies=[Depends(require_trusted_origin)])
def generate_mini_golden():
    return generate_golden(GenerationRequest())


@app.post("/api/governance/generate", status_code=202, dependencies=[Depends(require_trusted_origin)])
def generate_golden(payload: GenerationRequest):
    try:
        with CORPUS_LOCK:
            if payload.strategy == 'business_v2':
                from .business_golden import medium_plan, mini_plan
                base = current_coverage_plan(payload.profile, payload.plan_id) if payload.profile == 'mini' else json.loads((corpus.index_dir / 'coverage.json').read_text())
                if base['corpus_fingerprint'] != manifest_identity(current_manifest()):
                    raise ValueError('Topic Plan 已过期')
                planner = mini_plan if payload.profile == 'mini' else medium_plan
                plan = planner(base, corpus.chunks(), {'name':payload.profile, **GENERATION_PROFILES[payload.profile]})
                with store.connection() as connection:
                    connection.execute('INSERT OR IGNORE INTO coverage_plan_previews VALUES (?,?,?)', (plan['plan_id'], json.dumps(plan, ensure_ascii=False), plan['created_at']))
            else:
                plan = current_coverage_plan(payload.profile, payload.plan_id)
            run_id = store.start_generation_run(ai_service.model, payload.profile, coverage_plan=plan)
    except (ValueError, ProviderUnavailable) as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    threading.Thread(target=_run_mini_generation, args=(run_id, store, ai_service, corpus), daemon=True).start()
    return {"run_id": run_id, "status": "queued", "profile": payload.profile}


@app.post("/api/governance/generation-runs/{generation_run_id}/regenerate-failed", status_code=202, dependencies=[Depends(require_trusted_origin)])
def regenerate_failed(generation_run_id: str):
    try:
        store.claim_regeneration(generation_run_id, manifest_identity(current_manifest()))
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Generation run not found") from error
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    threading.Thread(target=_run_mini_generation, args=(generation_run_id, store, ai_service, corpus), kwargs={"regenerate": True}, daemon=True).start()
    return {"run_id": generation_run_id, "status": "generating"}


@app.post("/api/governance/generation-runs/{generation_run_id}/resume-quality", status_code=202, dependencies=[Depends(require_trusted_origin)])
def resume_generation_quality(generation_run_id: str):
    try:
        store.claim_quality_resume(generation_run_id, manifest_identity(current_manifest()))
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Generation run not found") from error
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    threading.Thread(target=_run_mini_generation, args=(generation_run_id, store, ai_service, corpus), kwargs={"resume_quality": True}, daemon=True).start()
    return {"run_id": generation_run_id, "status": "probing"}


_golden_recovery_threads = {}


def _golden_owner():
    from .paid_run import current_paid_run
    return {'auto_resume': True, 'execution_owner_pid': os.getpid(), 'worker_thread': threading.get_ident(),
            'controlled_paid_run': current_paid_run() is not None}


def _wait_golden_price(run_id, run_store):
    from .paid_schedule import wait_for_off_peak
    wait_for_off_peak(run_store, 'golden:' + run_id,
        lambda pause: run_store.update_generation_run(run_id,
            status=run_store.generation_run(run_id, qualification=False)['status'],
            validation={'price_pause': pause}))


def _wait_revision_price(revision_id, run_store):
    from .paid_schedule import wait_for_off_peak
    wait_for_off_peak(run_store, 'revision:' + revision_id,
        lambda pause: run_store.update_revision(revision_id, price_pause=pause))


def _golden_owner_alive(owner):
    pid = owner.get('execution_owner_pid')
    if pid == os.getpid():
        if owner.get('worker_thread') is None:
            return time.time() - (owner.get('worker_claimed_at') or 0) < 10
        return any(t.ident == owner.get('worker_thread') and t.is_alive() for t in threading.enumerate())
    if type(pid) is int and pid > 0:
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return False
        except PermissionError:
            return True
        return True
    return False


def recover_golden_jobs():
    """Resume only explicitly checkpointed jobs left by an exited owner."""
    with store.connection() as connection:
        generations = connection.execute("""SELECT r.id,r.status,
            json_extract(a.hard_validation_json,'$.auto_resume') auto_resume,
            json_extract(a.hard_validation_json,'$.execution_owner_pid') owner_pid,
            json_extract(a.hard_validation_json,'$.worker_thread') worker_thread,
            json_extract(a.hard_validation_json,'$.worker_claimed_at') claimed_at,
            json_extract(a.hard_validation_json,'$.quality_rerun.status') quality_status,
            json_extract(a.hard_validation_json,'$.quality_rerun.auto_resume') quality_auto,
            json_extract(a.hard_validation_json,'$.quality_rerun.execution_owner_pid') quality_pid,
            json_extract(a.hard_validation_json,'$.quality_rerun.worker_thread') quality_thread,
            json_extract(a.hard_validation_json,'$.quality_rerun.worker_claimed_at') quality_claimed_at
            FROM golden_generation_runs r JOIN golden_generation_artifacts a ON a.generation_run_id=r.id
            WHERE r.status IN ('queued','coverage','generating','validation','probing','qc')
               OR json_extract(a.hard_validation_json,'$.quality_rerun.status')='running'""").fetchall()
        revisions = connection.execute("""SELECT id,json_extract(audit_json,'$.auto_resume') auto_resume,
            json_extract(audit_json,'$.execution_owner_pid') owner_pid,
            json_extract(audit_json,'$.worker_thread') worker_thread,
            json_extract(audit_json,'$.worker_claimed_at') claimed_at
            FROM candidate_revision_runs WHERE status IN ('queued','generating','validating','probing','qc')""").fetchall()
    def start(key, target, args, kwargs=None):
        thread = _golden_recovery_threads.get(key)
        if thread and thread.is_alive():
            return
        thread = threading.Thread(target=target, args=args, kwargs=kwargs or {}, daemon=True)
        _golden_recovery_threads[key] = thread
        thread.start()
    for row in generations:
        quality = row['quality_status'] == 'running'
        nested_owner = quality and (row['quality_auto'] or row['status'] not in {'probing', 'qc'})
        owner = {'execution_owner_pid': row['quality_pid'] if nested_owner else row['owner_pid'],
                 'worker_thread': row['quality_thread'] if nested_owner else row['worker_thread'],
                 'worker_claimed_at': row['quality_claimed_at'] if nested_owner else row['claimed_at']}
        if not (row['quality_auto'] if nested_owner else row['auto_resume']) or _golden_owner_alive(owner):
            continue
        run = store.generation_run(row['id'], qualification=False)
        audit = run['artifacts']['hard_validation']
        state = audit.get('quality_rerun', {})
        if (state.get('controlled_paid_run') if quality else False) or (
                row['status'] in {'queued', 'coverage', 'generating', 'validation', 'probing', 'qc'}
                and audit.get('controlled_paid_run')):
            error = '受限费用运行已中断，需要沿用原费用授权和账本恢复'
            if quality:
                store.update_quality_rerun(row['id'], {'status': 'failed', 'error': error})
            if row['status'] in {'queued', 'coverage', 'generating', 'validation', 'probing', 'qc'}:
                store.update_generation_run(row['id'], status='failed', validation={'error': error, 'failed_stage': row['status']})
            continue
        if not store.claim_generation_recovery(row['id'], row['status'], owner, quality_status=row['quality_status'], nested_owner=nested_owner):
            continue
        if quality and row['status'] not in {'probing', 'qc'}:
            ids = state.get('question_ids') or state.get('selected_question_ids') or run['question_ids']
            start(row['id'], _run_quality_rerun, (row['id'], ids, store, ai_service, corpus), {'recovering': True})
        else:
            start(row['id'], _run_mini_generation, (row['id'], store, ai_service, corpus),
                  {'resume_quality': row['status'] in {'probing', 'qc'}, 'recovering': True})
    for row in revisions:
        if not row['auto_resume'] or _golden_owner_alive({'execution_owner_pid': row['owner_pid'], 'worker_thread': row['worker_thread'], 'worker_claimed_at': row['claimed_at']}):
            continue
        run = store.revision_run(row['id'])
        if run.get('controlled_paid_run'):
            error = '受限费用运行已中断，需要沿用原费用授权和账本恢复'
            if run.get('applied_at'):
                store.finish_revision_quality(row['id'], run.get('quality_results') or {}, error=error)
            else:
                store.update_revision(row['id'], status='failed', error=error)
            continue
        draft_kind = (run.get('active_draft') or {}).get('kind')
        target = (_run_revision_quality if run.get('applied_at') else
                  _regenerate_revision_draft if draft_kind in {'regenerate', 'reselect'} else
                  _resume_revision_edit if draft_kind == 'edit' else _prepare_revision)
        start(row['id'], target, (row['id'], store, ai_service, corpus))


def _run_mini_generation(run_id, run_store, service, run_corpus, *, regenerate=False, resume_quality=False, recovering=False, paid_run=None):
    from .paid_run import controlled_run
    if paid_run is not None and (regenerate or not resume_quality):
        raise ValueError('Controlled paid run only permits existing quality work')
    # Pass the run explicitly: ContextVars are not inherited by background threads.
    with controlled_run(paid_run):
        return _run_mini_generation_work(run_id,run_store,service,run_corpus,regenerate=regenerate,resume_quality=resume_quality,recovering=recovering)


def _run_mini_generation_work(run_id, run_store, service, run_corpus, *, regenerate=False, resume_quality=False, recovering=False):
    from .paid_run import current_paid_run
    initial = run_store.generation_run(run_id, qualification=False)
    stage = initial['status'] if resume_quality else 'generation'
    profile = initial["profile"]
    run_store.update_generation_run(run_id, status=initial['status'], validation=_golden_owner())

    generation_checkpoints = run_store.generation_run(run_id, qualification=False)['artifacts']['hard_validation'].get('generation_checkpoints', {})
    generation_checkpoints.update({key.removeprefix('generation:'): value for key, value in run_store.job_checkpoints(run_id).items() if key.startswith('generation:')})
    active_slot = None
    def generation_stage(slot, attempt, work):
        nonlocal active_slot
        if slot != active_slot:
            _wait_golden_price(run_id, run_store)
            active_slot = slot
        key = slot + ':' + str(attempt)
        checkpoint = generation_checkpoints.setdefault(key, {'attempts': []})
        if 'stage_result' not in checkpoint:
            def save(*args, **kwargs):
                run_store.save_job_checkpoint(run_id, 'generation:' + key, checkpoint)
            checkpoint['stage_result'] = perform_stage(checkpoint, 'generation', work, run_id + ':' + key,
                                                       automatic=False, check_stop=lambda: None, on_state=save)
            save()
        else:
            from .evaluation_stage import checkpoint_usage
            from .telemetry import collect_usage
            with collect_usage() as usage:
                usage.extend(checkpoint_usage(checkpoint))
        return checkpoint['stage_result']
    def generate(**kwargs):
        _wait_golden_price(run_id, run_store)
        if isinstance(service, AiService):
            kwargs['stage_runner'] = generation_stage
        return service.generate_mini_golden(chunks, on_progress=on_progress, **kwargs)

    def on_progress(event):
        nonlocal stage
        stage = event["stage"]
        if stage == "generating":
            run_store.persist_generation_attempt(run_id, event.get("candidate"), event["slot_audit"], slot=event["slot"], attempt=event["attempt"], model=service.model, slot_complete=event.get("slot_complete"))
        else:
            progress = {key: event[key] for key in ("stage", "slot", "attempt", "completed_slots") if key in event}
            if stage == 'coverage':
                current = run_store.generation_run(run_id, qualification=False)['artifacts']['hard_validation'].get('progress', {})
                progress['planned_pass'] = [current.get('operation_id'), current.get('refill_round')]
            run_store.update_generation_run(run_id, status=stage, coverage_plan=event.get("coverage_plan"), progress=progress)

    try:
        chunks = run_corpus.chunks()
        artifacts = initial['artifacts']
        audit = artifacts['hard_validation']
        fingerprint = manifest_identity(current_manifest())
        if recovering and (audit.get('corpus_fingerprint') != fingerprint or initial['model_version'] != service.model):
            raise ValueError('Corpus 或模型与原 Generation Run 不一致')
        frozen = audit.get('frozen_plan')
        if frozen:
            from .golden_v2 import digest
            if frozen['corpus_fingerprint'] != manifest_identity(current_manifest()) or frozen['chunk_fingerprint'] != digest(sorted(chunks, key=lambda item: item['chunk_id'])):
                raise ValueError('Coverage Plan 已失效：Corpus 已变化')
        complete = resume_quality
        regenerate = regenerate or (bool(audit.get('regeneration_count')) if recovering else bool(initial['question_ids']))
        progress = audit.get('progress', {})
        current_pass = [progress.get('operation_id'), progress.get('refill_round')]
        resume_plan = recovering and bool(artifacts['coverage_plan']) and (not regenerate or current_pass == progress.get('planned_pass'))
        first_round = (progress.get('refill_round') or 1) if regenerate else 1
        round_limit = 3 if regenerate and not (frozen and frozen.get('generation_strategy') == 'business_v2') else 1
        for round_number in ([] if resume_quality else range(first_round, round_limit + 1)):
            if regenerate or resume_plan:
                run = run_store.generation_run(run_id)
                progress = run['artifacts']['hard_validation'].get('progress', {})
                remaining_before = len(run["artifacts"]["coverage_plan"]) - len(run["question_ids"])
                if regenerate and resume_plan:
                    remaining_before = progress.get('phase_total', remaining_before)
                by_id = {chunk["chunk_id"]: chunk for chunk in chunks}
                passed = [run_store.question(question_id) for question_id in run["question_ids"]]
                existing = [{**row['raw'], **{key: row[key] for key in (
                    'test_category', 'question', 'reference_answer', 'evidence', 'negative_subtype')}} for row in passed]
                prior_audit = run["artifacts"]["slot_audit"]
                plan = []
                for slot in run["artifacts"]["coverage_plan"]:
                    source_ids = slot.get("material_chunk_ids") or slot.get("evidence_chunk_ids") or []
                    if not source_ids or any(chunk_id not in by_id for chunk_id in source_ids):
                        raise ValueError(f"{slot['slot']} 原始 Coverage 材料不可用")
                    if regenerate and not resume_plan and not frozen and slot["slot"] in prior_audit and len(prior_audit[slot["slot"]]) > 2 and prior_audit[slot["slot"]][-1]["validation_error"]:
                        original = by_id[source_ids[0]]
                        alternatives = [chunk for chunk in chunks if chunk["chunk_id"] not in source_ids and (chunk.get("document_id") == original.get("document_id") or original.get("product") and chunk.get("product") == original.get("product"))]
                        alternative = next(iter(sorted(alternatives, key=lambda chunk: chunk.get("document_id") != original.get("document_id"))), None)
                        if alternative:
                            source_ids = [alternative["chunk_id"]]
                            slot = {**slot, "material_chunk_ids": source_ids, "evidence_chunk_ids": source_ids if slot["test_category"] != "negative" else [], "selected_reason": "same_product_retry", "structured_type": None}
                    plan.append({**slot, "sources": [by_id[chunk_id] for chunk_id in source_ids]})
                pass_id = [progress.get('operation_id'), progress.get('refill_round')]
                cursor = progress.get('generation_cursor', {})
                resume = {'resume_cursor': cursor} if resume_plan and cursor.get('pass_id') == pass_id else {}
                generated = generate(plan=plan, existing=existing, prior_audit=prior_audit, profile=profile,
                                     coverage_plan=frozen, **resume)
                resume_plan = False
            else:
                frozen = run_store.generation_run(run_id)['artifacts']['hard_validation'].get('frozen_plan')
                kwargs = {'profile': profile}
                if frozen:
                    from .golden_v2 import digest
                    if frozen['corpus_fingerprint'] != manifest_identity(current_manifest()) or frozen['chunk_fingerprint'] != digest(sorted(chunks, key=lambda item: item['chunk_id'])):
                        raise ValueError('Coverage Plan 已失效：Corpus 已变化')
                    known = {c['chunk_id']: c for c in chunks}
                    kwargs['coverage_plan'] = frozen
                    kwargs['plan'] = [{**slot, 'sources': [known[key] for key in slot['material_chunk_ids']]} for slot in frozen['slots']]
                elif profile.get('name', 'mini') == 'mini':
                    kwargs = {}
                generated = generate(**kwargs)
            failed_slots = generated.get("failed_slots", [])
            continue_refill = regenerate and not (frozen and frozen.get('generation_strategy') == 'business_v2') and round_number < 3 and 0 < len(failed_slots) < remaining_before
            complete = run_store.complete_generation_slots(run_id, failed_slots=failed_slots, hard_validation=generated["hard_validation"], continue_refill=continue_refill)
            if complete or not continue_refill:
                break
        if not complete:
            return
        import uuid
        ids = run_store.generation_run(run_id, qualification=False)['question_ids']
        prior = run_store.generation_run(run_id, qualification=False)['artifacts']['hard_validation'].get('quality_rerun',{})
        stage = 'probing'
        if recovering and resume_quality and prior.get('status') == 'failed':
            raise ProviderUnavailable(prior.get('error') or '原 Probe/QC 已结束并记录失败')
        if not (recovering and prior.get('status') == 'running'):
            for slot in prior.get('slots', {}).values():
                slot.pop('final_retry_done', None)
            run_store.update_generation_run(run_id,status='probing',progress={'stage':'probing','probe_completed':0,'qc_skipped':0},
                validation={'quality_rerun':{**prior,**_golden_owner(),'status':'running','stage':'probe','attempt_id':uuid.uuid4().hex,'final_retry_started':False,
                    'error':None,'finished_at':None,'started_at':datetime.now(timezone.utc).isoformat()}})
        _run_quality_rerun(run_id,ids,run_store,service,run_corpus,generation_progress=True)
        outcome=run_store.generation_run(run_id,qualification=False)['artifacts']['hard_validation']['quality_rerun']
        if outcome['status']=='failed':
            raise ProviderUnavailable(outcome['error'])
        stage = "completed"
        run_store.update_generation_run(run_id, status="completed", progress={"stage": "completed"})
    except Exception as error:
        if current_paid_run(): current_paid_run().stop(type(error).__name__)
        run_store.update_generation_run(run_id, status="failed", validation={"error": str(error), "failed_stage": stage}, progress={"stage": "failed"})


@app.post("/api/governance/generation-runs/{generation_run_id}/rerun-quality", status_code=202, dependencies=[Depends(require_trusted_origin)])
def rerun_generation_quality(generation_run_id: str, anomalies_only: bool = False):
    try:
        run = store.generation_run(generation_run_id)
        expected = store._expected_count(run) if run else 0
        ids = store.update_quality_rerun(generation_run_id, {"status": "running", "stage": "probe", "completed": 0, "total": expected, "probe_passed": 0, "probe_failed": 0, "qc_passed": 0, "qc_failed": 0, "qc_skipped": 0, "slots": {}, "started_at": datetime.now(timezone.utc).isoformat()}, start=True, anomalies_only=anomalies_only)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Generation run not found") from error
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    threading.Thread(target=_run_quality_rerun, args=(generation_run_id, ids, store, ai_service, corpus), daemon=True).start()
    return {"run_id": generation_run_id, "status": "running"}


def _business_quality_step(run_store, service, run_corpus, candidate, peers):
    row = run_store.candidate_rows([candidate['id']])[0]
    if not row['quality_audit']:
        audit = service.business_quality_audit(candidate, [item['question'] for item in peers if item['id'] != candidate['id']])
        run_store.save_quality_audit(candidate['id'], audit)
    if candidate['probe_status'] != 'probe_passed':
        probe = run_store.run_probe(candidate['id'], service.retriever, run_corpus.chunks(), service.answerability_check, subtype_judge=service.negative_subtype_check, fail_on_judge_error=True)
        _require_probe_execution(probe)
        if probe['status'] != 'passed':
            return
    if candidate['qc_status'] not in {'qc_passed','qc_failed'}:
        _quality_check(run_store, service, candidate['id'])


def _require_probe_execution(probe):
    from .paid_run import current_paid_run
    if current_paid_run() and (probe.get('classification') == 'RETRIEVAL_EXECUTION_FAILED' or probe.get('probe_details',{}).get('probe_execution_status') == 'failed'):
        raise ProviderUnavailable('Probe retrieval execution failed; controlled paid run stopped')


def _quality_check(run_store, service, question_id):
    item, execution = run_store.capture_quality(question_id, qc=True)
    qc = service.quality_check(item)
    return qc, run_store.record_qc(question_id, qc, "failed" if qc.get("priority") == "P0" else "passed", execution=execution)


def _run_quality_rerun(run_id, ids, run_store, service, run_corpus, *, generation_progress=False, recovering=False):
    from .evaluation_stage import perform_stage
    from .golden_v2 import validate_golden_candidate
    from .providers import permanent_provider_error
    counters = {'completed':0,'probe_passed':0,'probe_failed':0,'qc_passed':0,'qc_failed':0,'qc_skipped':0,'technical_failed':0}
    validation_state = run_store.generation_run(run_id,qualification=False)['artifacts']['hard_validation']
    state = validation_state.get('quality_rerun',{})
    run_store.update_quality_rerun(run_id, {**_golden_owner(), 'selected_question_ids': ids})
    checkpoints = dict(state.get('checkpoints',{})); slots = dict(state.get('slots',{}))
    checkpoints.update({key.removeprefix('quality:'): value for key, value in run_store.job_checkpoints(run_id).items() if key.startswith('quality:')})
    attempt_id = state.get('attempt_id',run_id)
    def persist(**values):
        selected = [value for value in slots.values() if value.get('question_id') in ids]
        counters.update(completed=len(selected),
            probe_passed=sum(v.get('probe')=='passed' for v in selected),
            probe_failed=sum(v.get('probe')=='failed' for v in selected),
            qc_passed=sum(v.get('qc')=='qc_passed' for v in selected),
            qc_failed=sum(v.get('qc')=='qc_failed' for v in selected),
            qc_skipped=sum(v.get('qc')=='skipped' for v in selected),
            technical_failed=sum(v.get('execution_status')=='failed' for v in selected))
        run_store.update_quality_rerun(run_id,{**counters,'slots':slots,**values})
        if generation_progress:
            status = values.get('status')
            stage = status if status in {'completed','failed'} else 'probing' if values.get('stage') in {'probe','precheck','business_audit'} else 'qc'
            run_store.update_generation_run(run_id,status=stage,progress={'stage':stage,'slot':values.get('slot'),
                'probe_completed':counters['probe_passed']+counters['probe_failed'],
                'qc_completed':counters['qc_passed']+counters['qc_failed'],'qc_skipped':counters['qc_skipped'],
                'quality_processed':counters['completed'],'technical_failed':counters['technical_failed']})

    def persist_checkpoint(key, checkpoint, **values):
        run_store.save_job_checkpoint(run_id, 'quality:' + key, checkpoint)
        persist(**values)

    try:
        if recovering and validation_state.get('corpus_fingerprint') != manifest_identity(current_manifest()):
            raise ValueError('Corpus 已变化，不能恢复原来的 Probe/QC')
        chunks=run_corpus.chunks(); peers=[run_store.question(key) for key in run_store.generation_run(run_id,qualification=False)['question_ids']]
        for item in peers:
            validation=validate_golden_candidate({**item['raw'],**item},chunks)
            if not validation['valid']:raise ValueError(item['id']+' Probe前结构/来源检查失败：'+'; '.join(validation['blocking_errors']))
        for final_pass in range(1 if state.get('final_retry_started') else 0,2):
            if final_pass:
                state['final_retry_started']=True
                persist(final_retry_started=True)
            stage_run_id = run_id+':'+attempt_id+(':final-retry' if final_pass else '')
            for index,key in enumerate(ids,1):
                item=run_store.question(key);slot=item['raw'].get('coverage_slot') or f'Q{index:02}'
                if final_pass and (not (slots.get(slot,{}).get('execution_status') == 'failed' or slots.get(slot,{}).get('final_retry_pending')) or slots.get(slot,{}).get('final_retry_done')):
                    continue
                if not final_pass and slots.get(slot, {}).get('qc') in {'qc_passed', 'qc_failed', 'skipped'} and slots[slot].get('execution_status') != 'failed':
                    _, identity = run_store.capture_quality(key)
                    if checkpoints.get(key, {}).get('identity') == {k:v for k,v in identity.items() if k!='probe_id'}:
                        continue
                _wait_golden_price(run_id, run_store)
                if final_pass:
                    slots[slot]['final_retry_pending']=True
                else:
                    slots.pop(slot,None)
                phase = 'precheck'
                try:
                    validation=validate_golden_candidate({**item['raw'],**item},chunks)
                    if not validation['valid']:raise ValueError('Probe前结构/来源检查失败：'+ '; '.join(validation['blocking_errors']))
                    _,identity=run_store.capture_quality(key)
                    binding={k:v for k,v in identity.items() if k!='probe_id'}
                    cp=checkpoints.setdefault(key,{'attempts':[],'identity':binding})
                    if cp.get('identity')!=binding:
                        # Same question/Corpus: exact RPC payload hashes can reuse retrieval after a content revision.
                        from copy import deepcopy
                        requests={k:v for k,v in cp.get('provider_requests',{}).items() if v.get('phase')=='probe' and v.get('status')=='completed'} if cp.get('identity',{}).get('corpus_fingerprint')==binding.get('corpus_fingerprint') else {}
                        checkpoints[key]={'attempts':[],'identity':binding,'provider_requests':deepcopy(requests),'prior_content_checkpoints':[*cp.get('prior_content_checkpoints',[]),cp]}
                        cp=checkpoints[key]
                    def perform(stage,action):
                        nonlocal phase
                        phase = stage
                        previous=[a for a in cp['attempts'] if a.get('phase')==phase]
                        failed=previous and previous[-1].get('status')=='error'
                        history=run_store.probe_history(key) if phase=='probe' else []
                        malformed_quality = failed and (previous[-1].get('error_type') in {'ProviderInvalidResponse','ValueError','JSONDecodeError'}
                            or previous[-1].get('cause_type') in {'ValueError','JSONDecodeError','TypeError'})
                        malformed_probe = phase == 'probe' and (malformed_quality
                            or history and history[0].get('probe_details',{}).get('probe_execution_status')=='uncertain')
                        if previous and previous[-1].get('recorded_by_run_id')!=stage_run_id and (phase in {'qc','business_audit'} and malformed_quality or malformed_probe):
                            requests=cp.setdefault('provider_requests',{})
                            retired={k:v for k,v in requests.items() if v.get('phase')==phase and v.get('status')=='completed'
                                     and (phase!='probe' or v.get('provider','').lower()=='deepseek')}
                            if retired:
                                cp.setdefault('manual_resume_history',[]).append({'provider_requests':retired,'reason':'retry of invalid quality response'})
                                for request_key in retired:del requests[request_key]
                                persist_checkpoint(key,cp,stage=phase,slot=slot)
                        def save(*args, **kwargs):
                            persist_checkpoint(key, cp, stage=phase, slot=slot)
                        if phase not in {'qc', 'business_audit'}:
                            return perform_stage(cp, phase, action, stage_run_id, automatic=False, check_stop=lambda: None, on_state=save)
                        results = cp.setdefault('stage_results', {})
                        saved = results.get(phase, {})
                        if saved.get('run_id') != stage_run_id:
                            results[phase] = {'run_id': stage_run_id, 'value': perform_stage(
                                cp, phase, action, stage_run_id, automatic=False, check_stop=lambda: None, on_state=save)}
                            save()
                        return results[phase]['value']
                    row=run_store.candidate_rows([key])[0]
                    if item['raw'].get('generation_strategy')=='business_v2' and not row['quality_audit']:
                        audit=perform('business_audit',lambda:service.business_quality_audit(item,[q['question'] for q in peers if q['id']!=key]))
                        run_store.save_quality_audit(key,audit)
                    prior=run_store.probe_history(key)
                    reusable=prior and prior[0].get('probe_details',{}).get('probe_execution_status') not in {'failed','uncertain'} and all(prior[0].get('execution_identity',{}).get(k)==v for k,v in binding.items())
                    probe=prior[0] if reusable else perform('probe',lambda:run_store.run_probe(key,service.retriever,chunks,service.answerability_check,subtype_judge=service.negative_subtype_check,fail_on_judge_error=True))
                    if probe.get('probe_details',{}).get('probe_execution_status') == 'failed':
                        raise ProviderUnavailable('Golden Probe 检索技术执行失败：'+json.dumps(probe.get('probe_details',{}).get('execution_error'),ensure_ascii=False))
                    if probe.get('probe_details',{}).get('probe_execution_status') == 'uncertain':
                        raise ProviderUnavailable('Golden Probe 判断未完成：'+json.dumps(probe['probe_details'].get('negative_checks'),ensure_ascii=False))
                    slots[slot]={'question_id':key,'probe':probe['status'],'classification':probe.get('classification') or probe.get('probe_details',{}).get('classification'), 'final_retry_pending':bool(final_pass)}
                    if probe['status']=='passed':
                        _,identity=run_store.capture_quality(key,qc=True);prior_qc=run_store.qc_history(key)
                        if prior_qc and prior_qc[0]['result'].get('execution_identity')==identity and prior_qc[0]['status'] in {'qc_passed','qc_failed'}:
                            saved=prior_qc[0]
                        else:
                            qc=perform('qc',lambda:service.quality_check(run_store.question(key)))
                            saved=run_store.record_qc(key,qc,'passed',execution=identity)
                        slots[slot]['qc']=saved['status'];cp['qc_status']=saved['status']
                    else:
                        slots[slot]['qc']='skipped'
                    slots[slot].pop('final_retry_pending',None)
                    persist_checkpoint(key,cp,stage='qc',slot=slot)
                except Exception as error:
                    slots[slot] = {**slots.get(slot,{}), 'question_id':key, 'execution_status':'failed', 'failed_stage':phase, 'error':str(error), 'final_retry_done':bool(final_pass)}
                    if key in checkpoints:
                        persist_checkpoint(key, checkpoints[key], stage=phase, slot=slot)
                    else:
                        persist(stage=phase, slot=slot)
                    if isinstance(error, InterruptedError) or permanent_provider_error(error):
                        raise
        persist(status='completed',stage='completed',error='部分题目技术执行失败，成功阶段已保留' if counters['technical_failed'] else None,finished_at=datetime.now(timezone.utc).isoformat())
    except Exception as error:
        persist(status='failed',stage='failed',error=str(error),finished_at=datetime.now(timezone.utc).isoformat())


@app.post("/api/governance/questions/{question_id}/review", dependencies=[Depends(require_trusted_origin)])
def review_question(question_id: str, payload: ReviewRequest):
    try:
        return store.review_question(question_id, payload.decision, payload.actor, reason=payload.reason, tags=payload.tags, accept_qc_p0=payload.accept_qc_p0)
    except KeyError:
        raise HTTPException(status_code=404, detail="Golden question not found")
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.get("/api/governance/revisions")
def revision_runs(generation_run_id: str | None = None, active_only: bool = False, light: bool = False):
    if light:
        from .read_view import revision_progress
        return revision_progress(store,generation_run_id=generation_run_id,active_only=active_only)
    return store.revision_runs(generation_run_id,active_only=active_only)


@app.get("/api/governance/revisions/{revision_id}")
def revision_status(revision_id: str, light: bool = False):
    try:
        if light:
            from .read_view import revision_progress
            return revision_progress(store,revision_id)
        return store.revision_run(revision_id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Revision Run not found") from error


@app.post("/api/governance/questions/{question_id}/revision", status_code=202, dependencies=[Depends(require_trusted_origin)])
def create_revision(question_id: str, payload: RevisionRequest):
    if len(payload.tags) != 1 or payload.tags[0] not in {"业务价值偏低", "题型不纯", "表达过于接近原文", "证据不足", "答案不完整", "Subtype 错误", "与其他题重复", "其他"} or not payload.reason.strip():
        raise HTTPException(status_code=422, detail="请选择一项修订原因并填写说明")
    try:
        run = store.start_revision(question_id, payload.mode, payload.reason, payload.paired, payload.changes, corpus.chunks(), tags=payload.tags, replacement=payload.replacement, actor=payload.actor)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Candidate not found") from error
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    threading.Thread(target=contextvars.copy_context().run, args=(_prepare_revision,run["id"], store, ai_service, corpus), daemon=True).start()
    return {"id": run["id"], "status": "queued"}


def _prepare_revision(revision_id, run_store, service, run_corpus):
    run_store.update_revision(revision_id, **_golden_owner())
    try:
        chunks = run_corpus.chunks()
        run = run_store.revision_run(revision_id)
        if run['mode'] == 'manual_edit' and run.get('status') == 'validating' and not run.get('applied_at'):
            run_store.update_revision(revision_id, status='queued', stage='queued')
            run = run_store.revision_run(revision_id)
        generated = run.get("generated_drafts") if run["mode"] == "ai_regenerate" else None
        if run["mode"] == "ai_regenerate":
            if not run.get("material_selection"):
                selection = _revision_attempt(run_store, revision_id, 'material_selection', service,
                    lambda: service.select_revision_material(run, chunks))
                run_store.update_revision(revision_id, material_selection=selection, stage="material_selected")
                run = run_store.revision_run(revision_id)
            run_store.update_revision(revision_id, status="generating", stage="generating")
            def progress(index, total, item_id, drafts):
                run_store.update_revision(revision_id, stage="generating", progress={"current": index, "total": total}, generated_drafts=drafts)
            generated = _generate_revision_with_weak_keyword_repair(run, run_store, service, chunks, generated, progress)
            run_store.update_revision(revision_id, status="queued", stage="generated")
        run_store.prepare_revision(revision_id, chunks, similarity=service.revision_similarity, generated=generated)
    except Exception as error:
        stage = run_store.revision_run(revision_id)["stage"]
        run_store.update_revision(revision_id, status="failed", stage="failed", failed_stage=stage, error=str(error), error_type=type(error).__name__, error_detail=str(error.__cause__ or error))


def _generate_revision_with_weak_keyword_repair(run, run_store, service, chunks, existing=None, on_progress=None):
    # Compatibility name for existing callers; V1.2 has no weak-keyword repair gate.
    generated = dict(existing or {})
    attempts = list(run.get("generation_attempts", []))
    draft_attempt = (run.get("active_draft") or {}).get("number")
    attempts_allowed = (1,) if any(item['raw'].get('generation_path')=='business_question_first' for item in run['before'].values()) else (1,2)
    def progress(index, total, item_id, drafts):
        run_store.update_revision(run['id'], generated_drafts=drafts,
            progress={'current': index, 'total': total})
        if on_progress:
            on_progress(index, total, item_id, drafts)
    for attempt in attempts_allowed:
        prompt_run = {**run, 'repair_error': '；'.join(errors) if attempt > 1 else None}
        try:
            ids = sorted(run['question_ids'], key=lambda key: run['before'][key]['test_category'] == 'ablation')
            for index, item_id in enumerate(ids, 1):
                if item_id in generated:
                    continue
                generated = _revision_attempt(run_store, run['id'], 'generating', service,
                    lambda: service.generate_revision_drafts({**prompt_run, 'question_ids': [item_id]}, chunks, existing=generated),
                    question_id=item_id)
                progress(index, len(ids), item_id, generated)
        except Exception as error:
            attempts.append({'question_ids': run['question_ids'], 'draft_attempt': draft_attempt, 'attempt': attempt, 'error': str(error), 'at': datetime.now(timezone.utc).isoformat()})
            run_store.update_revision(run['id'], generation_attempts=attempts)
            raise
        _, errors, _, _ = run_store._validate_revision_drafts(run, chunks, service.revision_similarity, generated)
        attempts.append({'question_ids': run['question_ids'], 'draft_attempt': draft_attempt, 'attempt': attempt, 'at': datetime.now(timezone.utc).isoformat(), 'drafts': generated, 'validation_errors': errors})
        run_store.update_revision(run["id"], generation_attempts=attempts, generated_drafts=generated)
        if not errors or attempt == attempts_allowed[-1]:
            break
        failed_ids = {key for key in run['question_ids'] if any(error.startswith(key + ':') for error in errors)}
        generated = {key: value for key, value in generated.items() if key not in failed_ids}
        run_store.update_revision(run["id"], generated_drafts=generated)
    return generated


@app.post("/api/governance/revisions/{revision_id}/edit-draft", dependencies=[Depends(require_trusted_origin)])
def edit_revision_draft(revision_id: str, payload: RevisionDraftEditRequest):
    try:
        return store.edit_revision_preview(revision_id, payload.changes, payload.expected_hashes, corpus.chunks(), similarity=ai_service.revision_similarity)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Revision Run not found") from error
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.post("/api/governance/revisions/{revision_id}/regenerate-draft", status_code=202, dependencies=[Depends(require_trusted_origin)])
def regenerate_revision_draft(revision_id: str, payload: RevisionDraftRegenerateRequest):
    try:
        run = store.begin_revision_regeneration(revision_id, payload.question_id, payload.expected_hash, material_mode=payload.material_mode, reason=payload.reason, tags=payload.tags, manual_chunk_ids=payload.manual_chunk_ids)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Revision Run not found") from error
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    threading.Thread(target=_regenerate_revision_draft, args=(revision_id, store, ai_service, corpus), daemon=True).start()
    return {"id": run["id"], "status": run["status"]}


def _regenerate_revision_draft(revision_id, run_store, service, run_corpus):
    run_store.update_revision(revision_id, **_golden_owner())
    try:
        run = run_store.revision_run(revision_id)
        active = run["active_draft"]
        target = active["question_ids"][0]
        existing = {item_id: run_store._draft_change(run["drafts"][item_id]) for item_id in run["question_ids"] if item_id != target}
        selected = run_store._draft_change(run["drafts"][target])["source_chunk_ids"]
        material = dict(run.get("material_selection") or {})
        if active["kind"] == "reselect":
            manual = active.get("manual_chunk_ids")
            excluded = set(selected) | {key for source in run["before"][target]["evidence"] for key in source.get("source_chunk_ids", [])}
            prompt_run = {**run, "reason": active["reason"], "tags": active["tags"], "changes": {**run["changes"], target: {"context_chunk_ids" if run["before"][target]["test_category"] == "negative" else "source_chunk_ids": manual} if manual is not None else {}}, "force_reselect": True, "exclude_chunk_ids": {target: sorted(excluded)}}
            selection = {target: active["material_selection"]} if active.get("material_selection") else _revision_attempt(
                run_store, revision_id, 'material_selection', service,
                lambda: service.select_revision_material({**prompt_run, "question_ids": [target]}, run_corpus.chunks()))
            material[target] = selection[target]
            if not active.get("material_selection"):
                run_store.update_revision(revision_id, active_draft={**active, "material_selection": selection[target]}, draft_attempts=[*run["draft_attempts"][:-1], {**run["draft_attempts"][-1], "material_selection": selection[target]}], stage="material_selected")
            selected = selection[target]["chunk_ids"]
        elif target in material and selected:
            material[target] = {**material[target], "chunk_ids": selected}
        prompt_run = {**run, "reason": active.get("reason", run["reason"]), "changes": {**run["changes"], target: {"source_chunk_ids": selected}}, "material_selection": material}
        run_store.update_revision(revision_id, stage="generating")
        generated = _generate_revision_with_weak_keyword_repair(prompt_run, run_store, service, run_corpus.chunks(), existing)
        run_store.finish_revision_regeneration(revision_id, {target: generated[target]}, run_corpus.chunks(), similarity=service.revision_similarity)
    except Exception as error:
        run_store.fail_revision_regeneration(revision_id, str(error))


@app.post("/api/governance/revisions/{revision_id}/discard", dependencies=[Depends(require_trusted_origin)])
def discard_revision_draft(revision_id: str):
    try:
        return store.discard_revision(revision_id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Revision Run not found") from error
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.post("/api/governance/revisions/{revision_id}/apply", status_code=202, dependencies=[Depends(require_trusted_origin)])
def apply_revision(revision_id: str):
    try:
        run = store.apply_revision(revision_id, corpus.chunks(), similarity=ai_service.revision_similarity)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Revision Run not found") from error
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    threading.Thread(target=contextvars.copy_context().run, args=(_run_revision_quality,revision_id, store, ai_service, corpus), daemon=True).start()
    return {"id": run["id"], "status": run["status"]}


@app.post("/api/governance/revisions/{revision_id}/resume", status_code=202, dependencies=[Depends(require_trusted_origin)])
def resume_revision(revision_id: str):
    try:
        run = store.revision_run(revision_id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Revision Run not found") from error
    if run.get("applied_at"):
        try:
            store.resume_revision_quality(revision_id)
        except ValueError as error:
            raise HTTPException(status_code=409, detail=str(error)) from error
        worker = _run_revision_quality
    elif run["status"] != "interrupted":
        raise HTTPException(status_code=409, detail="仅中断的 Revision Run 可继续")
    elif run.get("active_draft", {}).get("kind") in {"regenerate", "reselect"}:
        store.update_revision(revision_id, status="generating", stage="generating")
        worker = _regenerate_revision_draft
    elif run.get("active_draft", {}).get("kind") == "edit":
        store.update_revision(revision_id, status="validating", stage="hard_validation")
        worker = _resume_revision_edit
    else:
        store.update_revision(revision_id, status="queued", stage="queued")
        worker = _prepare_revision
    threading.Thread(target=worker, args=(revision_id, store, ai_service, corpus), daemon=True).start()
    return {"id": revision_id, "status": store.revision_run(revision_id)["status"]}


def _resume_revision_edit(revision_id, run_store, service, run_corpus):
    run = run_store.revision_run(revision_id)
    try:
        run_store._finish_preview_attempt(revision_id, run["active_draft"]["changes"], run_corpus.chunks(), similarity=service.revision_similarity)
    except Exception as error:
        run_store.fail_revision_regeneration(revision_id, str(error))


def _run_revision_quality(revision_id, run_store, service, run_corpus):
    run_store.update_revision(revision_id, **_golden_owner())
    results = {}
    try:
        chunks = run_corpus.chunks()
        run = run_store.revision_run(revision_id)
        results = dict(run.get("quality_results") or {})
        from .providers import permanent_provider_error
        for final_pass in range(2):
            for index, item_id in enumerate(run["question_ids"], 1):
                if final_pass and results.get(item_id,{}).get('execution_status')!='failed':
                    continue
                if not final_pass and results.get(item_id, {}).get('probe') == 'passed' and results.get(item_id, {}).get('qc') in {'qc_passed', 'qc_failed'}:
                    continue
                _wait_revision_price(revision_id, run_store)
                try:
                    run=run_store.revision_run(revision_id)
                    candidate = run_store.question(item_id)
                    if candidate['raw'].get('generation_strategy') == 'business_v2' and not run_store.candidate_rows([item_id])[0]['quality_audit']:
                        peers = [run_store.question(key)['question'] for key in run_store.generation_run(run['generation_run_id'], qualification=False)['question_ids'] if key != item_id]
                        audit = _revision_attempt(run_store, revision_id, 'business_audit', service, lambda: service.business_quality_audit(candidate, peers), question_id=item_id)
                        run_store.save_quality_audit(item_id, audit)
                    completed = run_store.revision_quality_step(run, item_id)
                    if completed in {"done", "skipped"}:
                        results[item_id] = ({"probe": "passed", "qc": candidate["qc_status"]} if completed == "done"
                                            else {"probe": "failed", "qc": "skipped",
                                                  "probe_reason": run_store.probe_history(item_id)[0].get("reason")})
                        run_store.update_revision(revision_id, progress={"current": index, "total": len(run["question_ids"])}, quality_results=results)
                        continue
                    if completed == "qc":
                        run_store.update_revision(revision_id, status="qc", stage="qc", progress={"current": index - 1, "total": len(run["question_ids"])}, quality_results=results)
                    else:
                        run_store.update_revision(revision_id, status="probing", stage="probe", progress={"current": index - 1, "total": len(run["question_ids"])}, quality_results=results)
                        run_store.reset_qc_for_rerun(item_id)
                        probe = _revision_attempt(run_store, revision_id, "probe", service, lambda: run_store.run_probe(item_id, service.retriever, chunks, service.answerability_check, subtype_judge=service.negative_subtype_check, fail_on_judge_error=True), question_id=item_id)
                        if probe.get('probe_details',{}).get('probe_execution_status') in {'failed','uncertain'}:
                            raise ProviderUnavailable('Revision Probe 判断未完成：'+json.dumps(probe.get('probe_details',{}),ensure_ascii=False))
                        results[item_id] = {"probe": probe["status"], "probe_reason": probe.get("reason")}
                    if completed == "qc":
                        results[item_id] = {"probe": "passed", "probe_reason": (run.get("quality_results") or {}).get(item_id, {}).get("probe_reason")}
                    if results[item_id]["probe"] == "passed":
                        run_store.update_revision(revision_id, status="qc", stage="qc", quality_results=results)
                        qc, saved = _revision_attempt(run_store, revision_id, "qc", service, lambda: _quality_check(run_store, service, item_id), question_id=item_id)
                        results[item_id].update({"qc": saved["status"], "qc_reason": qc.get("reason")})
                    else:
                        results[item_id]["qc"] = "skipped"
                    run_store.update_revision(revision_id, status="probing", stage="probe", progress={"current": index, "total": len(run["question_ids"])}, quality_results=results)
                except Exception as error:
                    results[item_id]={**results.get(item_id,{}),'execution_status':'failed','error':str(error),
                        'error_type':type(error).__name__,'error_detail':str(error.__cause__ or error)}
                    run_store.update_revision(revision_id,quality_results=results)
                    if isinstance(error,InterruptedError) or permanent_provider_error(error):raise
        failures={key:value for key,value in results.items() if value.get('execution_status')=='failed'}
        if failures:
            message='；'.join(key+'：'+value['error'] for key,value in failures.items())
            run_store.finish_revision_quality(revision_id,results,error=message,error_type='TechnicalFailure',error_detail=message)
        else:
            run_store.finish_revision_quality(revision_id, results)
    except Exception as error:
        run_store.finish_revision_quality(revision_id, results, error=str(error), error_type=type(error).__name__, error_detail=str(error.__cause__ or error))


def _revision_attempt(run_store, revision_id, stage, service, work, *, question_id=None):
    from .evaluation_stage import perform_stage
    if stage in {'material_selection', 'generating'}:
        _wait_revision_price(revision_id, run_store)
    run = run_store.revision_run(revision_id)
    number = (run.get('active_draft') or {}).get('number', 0)
    key = 'revision:' + stage + ':' + str(number)
    read_checkpoint = getattr(run_store, 'job_checkpoint', None)
    checkpoint = read_checkpoint(revision_id, key) if read_checkpoint else None
    if question_id:
        key += ':' + question_id
        # Older paired revisions shared a key. Reuse exact RPC payloads and give each question its own retry history.
        saved_requests = dict((checkpoint or {}).get('provider_requests', {}))
        checkpoint = read_checkpoint(revision_id, key) if read_checkpoint else None
        checkpoint = checkpoint or {'attempts': [], 'provider_requests': saved_requests}
    checkpoint = checkpoint or {'attempts': []}
    previous = checkpoint['attempts'][-1] if checkpoint['attempts'] else {}
    if previous.get('status') == 'error' and (previous.get('error_type') in {'ProviderInvalidResponse', 'ValueError', 'JSONDecodeError'}
            or previous.get('cause_type') in {'ValueError', 'JSONDecodeError', 'TypeError'}):
        requests = checkpoint.setdefault('provider_requests', {})
        retired = {key: value for key, value in requests.items()
                   if value.get('status') == 'completed' and value.get('provider', '').lower() == 'deepseek'}
        checkpoint.setdefault('manual_resume_history', []).append({'provider_requests': retired, 'reason': 'retry invalid quality response'})
        for request in retired:
            del requests[request]
    def save(*args, **kwargs):
        if hasattr(run_store, 'save_job_checkpoint'):
            run_store.save_job_checkpoint(revision_id, key, checkpoint)
    started = time.perf_counter()
    error = None
    try:
        from .telemetry import collect_usage
        with collect_usage() as usage:
            return perform_stage(checkpoint, stage, work, revision_id + ':' + key, automatic=False,
                                 check_stop=lambda: None, on_state=save)
    except Exception as caught:
        error = caught
        raise
    finally:
        save()
        run = run_store.revision_run(revision_id)
        history = list(run.get("runtime_attempts") or [])
        history.append({"stage": stage, "attempt": len(checkpoint['attempts']), "error_type": type(error).__name__ if error else None, "error": str(error.__cause__ or error) if error else None, "elapsed_ms": round((time.perf_counter() - started) * 1000), "result": "failed" if error else "passed", "provider": "DeepSeek" if getattr(service, "model", None) else None, "model": getattr(service, "model", None), "token_usage":usage})
        run_store.update_revision(revision_id, runtime_attempts=history)


@app.post("/api/governance/review-batch", dependencies=[Depends(require_trusted_origin)])
def review_mini_batch(payload: BatchReviewRequest):
    """A single explicit operator action writes individual, auditable Human Review decisions."""
    try:
        return store.review_generation_batch(payload.question_ids, payload.actor, confirmed_manual_review=payload.confirmed_manual_review, reason=payload.reason, review_notes=payload.review_notes,
                                             review_audit=payload.review_audit.model_dump() if payload.review_audit else None)
    except KeyError:
        raise HTTPException(status_code=404, detail="Golden question not found")
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except sqlite3.Error as error:
        logging.getLogger(__name__).exception("Golden freeze database request failed")
        raise HTTPException(status_code=503, detail="Golden 冻结数据库请求失败，请刷新核对 Snapshot 后重试") from error


@app.post('/api/governance/reviewed-import', status_code=201, dependencies=[Depends(require_trusted_origin)])
def import_reviewed_csv(payload: ReviewedImportRequest):
    try:
        return store.import_reviewed_candidates(payload.candidates, payload.source_sha256, source=payload.source, review_note=payload.review_note, machine_checks=payload.machine_checks)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post('/api/governance/owner-delegated-review',dependencies=[Depends(require_trusted_origin)])
def owner_delegated_review(payload: OwnerDelegatedReviewRequest):
    try:
        return store.review_owner_delegated_batch(payload.generation_run_id,payload.authorization_id,payload.reviews)
    except KeyError as error:
        raise HTTPException(status_code=404,detail='Delegated working set not found') from error
    except (ValueError,OSError) as error:
        raise HTTPException(status_code=409,detail=str(error)) from error


@app.post("/api/governance/generation-runs/{generation_run_id}/snapshot", status_code=201, dependencies=[Depends(require_trusted_origin)])
def create_generation_snapshot(generation_run_id: str):
    try:
        return store.create_generation_snapshot(generation_run_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Generation run not found")
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.put("/api/governance/questions/{question_id}", dependencies=[Depends(require_trusted_origin)])
def update_question(question_id: str, payload: QuestionUpdateRequest):
    try:
        return store.update_question(question_id, payload.question.strip(), payload.reference_answer, payload.evidence, payload.actor, chunks=corpus.chunks(), similarity=ai_service.revision_similarity)
    except KeyError:
        raise HTTPException(status_code=404, detail="Golden question not found")
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.post("/api/governance/questions/{question_id}/probe", dependencies=[Depends(require_trusted_origin)])
def probe_question(question_id: str):
    try:
        store.require_generation_ready(question_id)
        result = store.run_probe(question_id, ai_service.retriever, corpus.chunks(), ai_service.answerability_check, subtype_judge=ai_service.negative_subtype_check)
        return {"status": store.question(question_id)["probe_status"], **result}
    except KeyError:
        raise HTTPException(status_code=404, detail="Golden question not found")
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.post("/api/governance/questions/{question_id}/qc", dependencies=[Depends(require_trusted_origin)])
def qc_question(question_id: str):
    try:
        store.require_generation_ready(question_id)
        _, saved = _quality_check(store, ai_service, question_id)
        return saved
    except KeyError:
        raise HTTPException(status_code=404, detail="Golden question not found")
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


def persisted_evaluation_progress(run):
    if run and not task_leases.complete_evaluation(run['status'], run['result']):
        with store.connection() as connection:
            completed=connection.execute('SELECT count(DISTINCT question_id) FROM evaluation_case_results WHERE run_id=?',(run['id'],)).fetchone()[0]
        result={**run.get('result',{}),'completed':completed,'total':len((run.get('dataset_snapshot') or json.loads(run.get('dataset_snapshot_json','{}'))).get('question_ids',[]))}
        status = 'partial' if run['status'] == 'completed' else run['status']
        return {**run, 'status':status, 'result':result}
    return run


def requires_foundation_upgrade(judge):
    if not policy_current(judge): return True
    try:
        from .providers import judge_thinking
        with judge_thinking(judge.get('judge_thinking',{}).get('reasoning_effort', 'off')):
            EvaluationRunner(store, ai_service)._require_generation_contract(judge)
    except ValueError:
        return True
    return False


@app.get("/api/evaluation")
@read_view()
def evaluation(active_task: bool = False, light: bool = False):
    identity = store.current_baseline_identity()
    run = store.evaluation_run(identity["current_baseline_id"], light=light) if identity["current_baseline_id"] else None
    if active_task or (not identity.get('baseline_designation') and run is None):
        with store.connection() as connection:
            latest = connection.execute("""SELECT id FROM evaluation_runs WHERE dataset_version_id=?
                AND json_extract(config_json,'$.run_target')='baseline'""" +
                ("" if active_task else " AND (status IN ('queued','running','recovering','partial','failed')"
                    " OR status='completed' AND json_extract(result_json,'$.evaluation_complete')=0)") +
                " ORDER BY created_at DESC,rowid DESC LIMIT 1",(identity['current_golden_id'],)).fetchone()
        if latest:run=persisted_evaluation_progress(store.evaluation_run(latest['id'],light=light))
    diagnostics = product_diagnostics(store,run) if run and not light else {}
    return {"diagnostic_categories":DIAGNOSTIC_CATEGORIES,"product_diagnostics":diagnostics,"runtime_contract":EVALUATION_RUNTIME_CONTRACT, **(run or {"status": "not_run", "data_source": "real", "message": identity["baseline_unavailable_reason"]}), **identity, **({"requires_policy_upgrade":bool(identity.get("requires_policy_upgrade")) or requires_foundation_upgrade(run.get("judge",{}))} if run else {})}


def case_list_row(row, *, light=False):
    if not row.get('diagnostic_view'):
        from .agent_inputs import prepare_baseline_rows
        run = store.evaluation_run(row['run_id']) if row.get('run_id') else None
        row = prepare_baseline_rows(run, [row])[0]
    result = {**row['result'],'diagnostic_view':row['diagnostic_view']}
    if light:
        result = {key:value for key,value in result.items() if key!='retrieved_chunks'}
        result['programmatic_metrics'] = {key:value for key,value in result.get('programmatic_metrics',{}).items() if not isinstance(value,(dict,list)) or key=='evidence_coverage'}
        judge = result.get('judge_result',{})
        result['judge_result'] = {key:judge[key] for key in ('correctness','faithfulness','completeness','reason','verdict','behavior_pass') if key in judge}
        result['judge_result']['checks'] = [{key:check[key] for key in ('requirement','met') if key in check} for check in judge.get('checks',[])]
    return {**{k:v for k,v in row.items() if k not in {'result_json','diagnostic_view'}},'result':result, **({'details_loaded':False} if light else {})}


def baseline_case_faults(baseline, rows, diagnosis_version=None):
    from . import evidence_roles, rules
    from .agent_mechanism import faults_for_cases

    version = evidence_roles.version_for(baseline, diagnosis_version)
    faults = faults_for_cases(baseline, [row['result'] for row in rows], rows, decision_version=version)
    if version == evidence_roles.VERSION:
        return faults
    return {qid: {**fault, 'layer': rules.BAD_CASE_TYPES.get(fault['code'], (None,))[0]}
            for qid, fault in faults.items()}


@app.get("/api/bad-cases")
@read_view()
def bad_cases(light: bool = False, baseline_id: str | None = None,
              diagnosis_version: Literal['122f', '126b'] | None = None):
    current=baseline_id or store.current_baseline_identity()['current_baseline_id']
    from . import evidence_roles, verdict
    from .agent_inputs import baseline_bad_case_rows
    baseline = store.evaluation_run(current) if current else None
    version = evidence_roles.version_for(baseline, diagnosis_version)
    use_final = version != evidence_roles.VERSION or bool(baseline and verdict.uses_final(baseline['result']))
    rows = baseline_bad_case_rows(store, baseline, use_final=use_final)
    faults = baseline_case_faults(baseline, rows, version)
    return [case_list_row({**row, 'result': {**row['result'], 'bad_case_fault': faults[row['question_id']]}},
                          light=light) for row in rows]


@app.get("/api/bad-cases/{case_id}")
@read_view()
def bad_case(case_id: str, diagnosis_version: Literal['122f', '126b'] | None = None):
    from . import evidence_roles, verdict
    from .agent_inputs import baseline_bad_case_rows

    with store.connection() as connection:
        row = connection.execute('SELECT * FROM bad_cases WHERE id=?',(case_id,)).fetchone()
    run_id = row['run_id'] if row else None
    if run_id is None and case_id.startswith('BC-EVAL-'):
        run_id = 'EVAL-' + case_id.removeprefix('BC-EVAL-').partition('-')[0]
    run = store.evaluation_run(run_id) if run_id else None
    version = evidence_roles.version_for(run, diagnosis_version)
    item = None
    if run and (version == evidence_roles.VERSION or verdict.records(store, run_id)):
        use_final = version != evidence_roles.VERSION or verdict.uses_final(run['result'])
        item = next((r for r in baseline_bad_case_rows(store, run, use_final=use_final) if r['id'] == case_id), None)
    elif row:
        item = {**dict(row),'result':{**json.loads(row['result_json']),'run_id':run_id,'question_id':row['question_id']}}
    if item is None:
        raise HTTPException(status_code=404, detail="Bad case not found")
    fault = baseline_case_faults(run, [item], version)[item['question_id']]
    item = {**item, 'result': {**item['result'], 'bad_case_fault': fault}}
    return {**case_list_row(item),'dataset_snapshot':json.loads(run['dataset_snapshot_json']) if run else {}}


def experiment_resume_view(experiment):
    runner=EvaluationRunner(store,ai_service)
    candidates=[]
    for candidate in experiment['candidates']:
        if candidate['status']=='failed':
            try:plan=runner.candidate_resume_plan(candidate['id'],manual_resume=True)
            except ValueError as error:plan={'can_resume':False,'reason':str(error)}
            candidate={**candidate,'resume_plan':plan}
        candidates.append(candidate)
    return {**experiment,'candidates':candidates}


@app.get("/api/optimization")
@evaluation_display
@read_view()
def optimization(light: bool = False, planning: bool = False, active_only: bool = False):
    identity = store.current_baseline_identity()
    if active_only:
        experiment_id = identity['current_experiment_id']
        if not experiment_id or store.optimization_cycle_state(experiment_id).get('status') not in {'queued', 'running', 'recovering'}:
            return {}
    experiment, coverage, rows = None, None, []
    if identity['current_experiment_id']:
        if planning or not light:
            from .agent_coverage import coverage_inputs
            experiment, _, rows, _, coverage = coverage_inputs(store, identity['current_experiment_id'], display_only=light)
        else:
            experiment = store.experiment(identity['current_experiment_id'],light=True)
    if experiment is None:
        from .policy import MAX_EVALS
        budget = {'used': 0, 'max': MAX_EVALS, 'reserved_for_d': 1, 'remaining': MAX_EVALS, 'remaining_for_abc': MAX_EVALS - 1}
        return {"status": "not_run", 'evaluation_budget': budget, **({"bad_cases":bad_cases(light=True)} if planning else {}), "data_source": "real", "message": identity["baseline_unavailable_reason"] or "当前 Baseline 尚未运行 Optimization Agent", **identity}
    experiment = store.with_agent_trace_strategies(experiment)
    if light:
        result = light_value({**(experiment_resume_view(experiment) if planning else experiment),
            'data_source':'real','recommendation':store.recommendation(experiment['id']),**identity})
        if planning:
            result.update(coverage_plan=coverage, bad_cases=[case_list_row(row,light=True) for row in rows])
        return agent_round_display(result)
    return agent_round_display({**experiment_resume_view(experiment), "coverage_plan":coverage, "data_source": "real", "recommendation": store.recommendation(experiment["id"]), **identity})


@app.get("/api/versions")
@evaluation_display
def versions(page: int = Query(1, ge=1), limit: int = Query(50, ge=1, le=50)):
    rows=sorted(store.production_versions(),key=lambda r:r['status']!='active')
    return rows[(page-1)*limit:page*limit]


@app.get("/api/pipeline")
@evaluation_display
def pipeline():
    knowledge_state = knowledge()
    identity = store.current_baseline_identity()
    baseline = store.evaluation_run(identity["current_baseline_id"]) if identity["current_baseline_id"] else None
    active = store.active_production()
    draft = store.pipeline_draft()
    return {
        **identity,
        "config_draft": draft,
        "baseline_defaults": rules.BASELINE,
        "rules": rules.RULES,
        "qualification_description": qualification_description(),
        "data_version": hashlib.sha256(json.dumps([rules.RULES_HASH, identity, draft, active["id"] if active else None, knowledge_state["identity"], knowledge_state["coverage_status"]], sort_keys=True).encode()).hexdigest(),
        "draft_identity": identity,
        "frozen_models": {"generation": ai_service.provider.settings.model, "judge": ai_service.provider.settings.model},
        "draft_stale": bool(draft and draft["identity"] != identity),
        "active_version_id": active["id"] if active else None,
        "active_version": active,
        "config": active["config"] if active else DEFAULT_PIPELINE_CONFIG,
        "baseline_id": baseline["id"] if baseline else None,
        "baseline_config": baseline["config"] if baseline else None,
        "search_space": search_space_contract(),
        "fixed_parameters": FIXED_PIPELINE_PARAMETERS,
        "locked_parameters": sorted(EXCLUDED_AUTOMATIC_PARAMETERS),
        "index": knowledge_state["index"],
        "knowledge": knowledge_state,
        "pricing": price_config(),
        "last_execution_metrics": next((row.get("metrics") for row in store.monitoring_events() if row.get("metrics", {}) and row["metrics"].get("stages")), None),
    }


class PipelineDraftRequest(BaseModel):
    config: dict | None = None
    identity: dict


@app.post("/api/pipeline/draft", dependencies=[Depends(require_trusted_origin)])
def save_pipeline_draft(payload: PipelineDraftRequest):
    identity = store.current_baseline_identity()
    if payload.identity != identity:
        raise HTTPException(status_code=409, detail="配置基准已变化，请刷新后保存草稿")
    if payload.config is not None:
        validation = validate_candidate_config(payload.config)
        if not validation["valid"]:
            raise HTTPException(status_code=422, detail="；".join(validation["errors"]))
    draft = store.save_pipeline_draft({"config": payload.config, "identity": identity} if payload.config is not None else None)
    return {"config_draft": draft, "identity": identity}


@app.get("/api/monitoring")
def monitoring(page: int = Query(1, ge=1), limit: int = Query(50, ge=1, le=50)):
    all_events = store.monitoring_events()
    events=all_events[(page-1)*limit:page*limit]
    active = store.active_production()
    confirmed = [e for e in all_events if e.get('bad_case') and e.get('determinable') and e.get('source', {}).get('production_version_id') == (active or {}).get('id')]
    event_ids={e['id'] for e in events};triggers={}
    for trigger in store.optimization_triggers():
        if trigger['event_id'] in event_ids:triggers.setdefault(trigger['event_id'],trigger)
    return {"events": events, "triggers": list(triggers.values()), "agent_progress": monitoring_agent_progress(all_events),
            "candidate_pool_count": store.monitoring_candidate_pool_count(),
            "recommendation": {"status": "needs_human_review" if confirmed else "insufficient_signal", "event_ids": [e['id'] for e in confirmed], "reason": "已有人工判定QA失败，建议核对影响与兼容回滚范围；不自动回滚" if confirmed else "已有QA信号不足以建议回滚；不产生额外监测或Judge调用"}, **store.current_baseline_identity()}


@app.post("/api/monitoring/events", status_code=201, dependencies=[Depends(require_trusted_origin)])
def record_monitoring_event(payload: MonitoringEventRequest):
    try:
        event = store.record_monitoring_event(question=payload.question, answer=payload.answer, bad_case=payload.bad_case, severity=payload.severity, determinable=payload.determinable)
        return {"event": event, "trigger": store.optimization_trigger_for_event(event["id"])}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/api/monitoring/events/{event_id}/assessment", dependencies=[Depends(require_trusted_origin)])
def assess_monitoring_event(event_id: str, payload: MonitoringAssessmentRequest):
    try:
        event = store.assess_monitoring_event(event_id, bad_case=payload.bad_case, severity=payload.severity, reason=payload.reason, label=payload.label)
        return {"event": event, "trigger": store.optimization_trigger_for_event(event_id)}
    except KeyError:
        raise HTTPException(status_code=404, detail="Monitoring event not found")
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/api/monitoring/triggers/{trigger_id}/confirm", dependencies=[Depends(require_trusted_origin)])
def confirm_monitoring_trigger(trigger_id: str, payload: ReviewRequest):
    if payload.decision != "approved":
        raise HTTPException(status_code=422, detail="Human Confirm 必须为 approved；拒绝时保留 Pending Trigger 供人工处理")
    try:
        return store.confirm_optimization_trigger(trigger_id, payload.actor)
    except KeyError:
        raise HTTPException(status_code=404, detail="Optimization Trigger not found")
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.get("/api/readiness")
def readiness():
    return ai_service.readiness()


@app.post("/api/ai-readiness/probe", dependencies=[Depends(require_trusted_origin)])
def probe_readiness():
    return ai_service.probe()


@app.post("/api/experiments/run", status_code=201, dependencies=[Depends(require_trusted_origin)])
def run_experiments(payload: ExperimentRequest | None = None):
    completed = require_current_baseline()
    current_id=store.current_baseline_identity().get("current_experiment_id")
    if current_id:
        require_idle_cycle(store.experiment(current_id))
    try:
        from . import agent126c
        current = store.experiment(current_id, light=True) if current_id else None
        chosen = payload.decision_contract_version if payload else None
        if (agent126c.enabled((current or {}).get('result', {})) or chosen in agent126c.VERSIONS
                or current is None and completed['id'] == agent126c.E8_BASELINE):
            if payload and payload.trigger_id:
                raise ValueError('126c 从独立的 Baseline 从头建立实验')
            current_result = (current or {}).get('result', {})
            version = chosen or current_result.get('decision_contract_version') or agent126c.VERSION
            use_current = current_result.get('decision_contract_version') == version
            run_id = current_id if use_current else store.create_experiment(completed['id'], decision_contract_version=version)
            state = WorkflowEngine(store, ai_service, run_id).start('next_round', background=False)
            allowed = {'completed', 'recommended'} if version in agent126c.FULL_ROUND_VERSIONS else {'completed'}
            if state.get('status') not in allowed:
                raise ValueError(state.get('last_error') or 'Agent 仍在规划')
            return store.experiment(run_id)
        return OptimizationAgent(store, ai_service.provider, runtime=ai_service).generate(completed["id"], payload.trigger_id if payload else None)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=round_display_text(str(error))) from error


class InheritRoundsRequest(BaseModel):
    rounds: Annotated[int, Field(strict=True, gt=0)]


@app.post('/api/experiments/{run_id}/inherit', status_code=201, dependencies=[Depends(require_trusted_origin)])
def inherit_experiment_rounds(run_id: str, payload: InheritRoundsRequest):
    try:
        new_id = store.inherit_strategy_rounds(run_id, payload.rounds)
        return light_value(store.experiment(new_id, light=True))
    except ValueError as error:
        raise HTTPException(409, round_display_text(str(error))) from error


@app.get("/api/experiments/{run_id}")
@evaluation_display
def experiment(run_id: str, light: bool = False):
    result = store.experiment(run_id,light=light)
    if result is None:
        raise HTTPException(status_code=404, detail="Experiment not found")
    result = agent_round_display({**store.with_agent_trace_strategies(result), 'recommendation': store.recommendation(run_id)})
    if light:
        return {key:value for key,value in light_value(result).items() if key in {'id','status','baseline_run_id','result','candidates','evaluation_budget','rounds','recommendation'}}
    return result


@app.get("/api/agent/stability-retest")
def agent_stability_retest():
    from .agent_stability_read import saved_stability_retest
    return saved_stability_retest()


@app.get("/api/experiments/{run_id}/round-trace/{round_number}")
@read_view()
def experiment_round_trace(run_id: str, round_number: int):
    with store.connection() as connection:
        saved = connection.execute("""
            SELECT id, created_at, result_json FROM agent_traces
            WHERE experiment_id=? AND status='completed' AND json_valid(result_json)
              AND json_extract(result_json, '$.round')=?
            ORDER BY id DESC LIMIT 1
        """, (run_id, round_number)).fetchone()
    if saved is None:
        return {"status": "not_saved"}
    return {"status": "saved", "id": saved["id"], "created_at": saved["created_at"],
            "result": agent_round_display(json.loads(saved["result_json"]))}


class CoveragePlanRequest(BaseModel):
    binding: str


@app.post("/api/experiments/{run_id}/complete-plan", dependencies=[Depends(require_trusted_origin)])
def complete_experiment_plan(run_id: str, payload: CoveragePlanRequest):
    from .agent_coverage import complete_coverage
    try:
        backup=store.database_path.parent/'audit_backups'/f"coverage-{datetime.now().strftime('%Y%m%d%H%M%S%f')}.db"
        return complete_coverage(store,run_id,expected_binding=payload.binding,backup_path=backup)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.post("/api/experiments/{run_id}/continue", dependencies=[Depends(require_trusted_origin)])
def continue_experiment(run_id: str):
    experiment = store.experiment(run_id)
    if experiment is None:
        raise HTTPException(status_code=404, detail="Experiment not found")
    require_current_baseline(experiment["baseline_run_id"])
    require_idle_cycle(experiment)
    try:
        state = WorkflowEngine(store, ai_service, run_id).start('next_round', background=False)
        if state.get('status') != 'completed':
            raise ValueError(state.get('last_error') or '下一轮仍在处理，请查看实验运行进度')
        return store.experiment(run_id)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.post("/api/experiments/{run_id}/recommendation", dependencies=[Depends(require_trusted_origin)])
def select_recommendation(run_id: str, payload: RecommendationRequest):
    experiment = store.experiment(run_id)
    if experiment is None:
        raise HTTPException(status_code=404, detail="Experiment not found")
    require_current_baseline(experiment["baseline_run_id"])
    require_idle_cycle(experiment)
    try:
        require_gate_request_actor('gate2', payload.actor, allow_self_check=True)
        return store.select_recommendation(run_id, payload.candidate_id, payload.actor,
            delegated_review=payload.delegated_review.model_dump() if payload.delegated_review else None)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


class PaidActionRequest(BaseModel):
    pass


class RuntimeSettingsRequest(BaseModel):
    off_peak_only: bool = Field(strict=True)
    audit_note: str | None = None


class UnattendedRequest(BaseModel):
    enabled: bool = Field(strict=True)
    actor: str = Field(min_length=1, max_length=200)
    audit_note: str | None = None


@app.post('/api/runtime-settings/unattended', dependencies=[Depends(require_trusted_origin)])
def update_unattended_authorization(payload: UnattendedRequest):
    from .paid_schedule import set_unattended_authorization
    try:
        require_gate_request_actor('gate2', payload.actor)
        return set_unattended_authorization(store, payload.enabled, payload.actor, audit_note=payload.audit_note)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


class RunNowRequest(BaseModel):
    evaluation_id: str | None = None
    experiment_id: str | None = None
    calibration_group: Literal['max', 'high', 'low'] | None = None
    generation_id: str | None = None
    revision_id: str | None = None
    diagnostic_id: str | None = None
    acknowledge_peak_price: Literal[True]


@app.get('/api/runtime-settings')
def runtime_settings():
    from .paid_schedule import schedule_status, active_pauses, unattended_authorization
    from .baseline_chain import chain_status
    return {**schedule_status(store), 'active_pauses':active_pauses(store), 'unattended_authorization':unattended_authorization(store), 'baseline_agent_chain':chain_status(store)}


@app.post('/api/runtime-settings', dependencies=[Depends(require_trusted_origin)])
def update_runtime_settings(payload: RuntimeSettingsRequest):
    from .paid_schedule import set_settings
    set_settings(store, payload.off_peak_only)
    if payload.audit_note:
        from .paid_schedule import _write
        _write(store,'off_peak_audit_note',payload.audit_note)
    return runtime_settings()


@app.post('/api/runtime-settings/run-now', dependencies=[Depends(require_trusted_origin)])
def run_now(payload: RunNowRequest):
    from .paid_schedule import set_run_now
    if sum(bool(value) for value in (payload.evaluation_id, payload.experiment_id, payload.generation_id, payload.revision_id)) != 1:
        raise HTTPException(422, '请指定一个已运行的任务')
    if payload.diagnostic_id:
        if not payload.evaluation_id or payload.calibration_group:
            raise HTTPException(422, '诊断批次须指定源评测和一个批次')
        job=store.job_checkpoint(payload.evaluation_id,'diagnostic-batch:'+payload.diagnostic_id)
        if not job or job.get('status') not in {'waiting','running'}:
            raise HTTPException(409,'诊断批次未运行')
        set_run_now(store,'diagnostic:'+payload.evaluation_id+':'+payload.diagnostic_id)
    elif payload.calibration_group:
        if not payload.evaluation_id:
            raise HTTPException(422, '校准任务须指定源评测')
        job = followup_jobs.progress(payload.evaluation_id, payload.calibration_group)
        if job.get('status') not in {'running', 'starting'}:
            raise HTTPException(409, '校准任务未运行')
        set_run_now(store, 'calibration:' + payload.evaluation_id + ':' + payload.calibration_group)
    elif payload.generation_id:
        run = store.generation_run(payload.generation_id, qualification=False)
        if not run or run['status'] not in {'queued', 'running', 'generating', 'coverage', 'validation', 'validating', 'probing', 'qc'}:
            raise HTTPException(409, '出题或质检任务未运行')
        set_run_now(store, 'golden:' + payload.generation_id)
    elif payload.revision_id:
        run = store.revision_run(payload.revision_id)
        if not run or run['status'] not in {'queued', 'generating', 'validating', 'probing', 'qc'}:
            raise HTTPException(409, '修订任务未运行')
        set_run_now(store, 'revision:' + payload.revision_id)
    elif payload.evaluation_id:
        run = store.evaluation_run(payload.evaluation_id, light=True)
        if not run or run['status'] not in {'queued', 'running', 'recovering'} or run['result'].get('stop_request'):
            raise HTTPException(409, '任务未运行；立即运行不能启动已停止或已完成的任务')
        set_run_now(store, 'evaluation:' + payload.evaluation_id)
    else:
        from .paid_schedule import composite_active
        experiment = store.experiment(payload.experiment_id, light=True)
        result = (experiment or {}).get('result', {})
        cycle = result.get('optimization_cycle') or {}
        with store.connection() as connection:
            if cycle.get('stop_request'):
                raise HTTPException(409, '用户已停止任务')
            if task_leases.cycle_active(connection, payload.experiment_id, cycle):
                kind = 'cycle:'
            elif task_leases.agent_active(connection, payload.experiment_id, result,
                                          legacy_generating=bool(experiment and experiment['status'] == 'generating')):
                kind = 'agent:'
            elif composite_active(connection, payload.experiment_id, result.get('composite_schedule') or {}):
                kind = 'composite:'
            else:
                raise HTTPException(409, '任务未运行；立即运行不能启动已停止的循环')
        set_run_now(store, kind + payload.experiment_id)
    return {'status': 'resuming', 'message': '已临时忽略时段限制；高峰期间按高峰价计费', 'off_peak_only': runtime_settings()['off_peak_only']}


@app.post('/api/experiments/{run_id}/composite', dependencies=[Depends(require_trusted_origin)])
def create_composite(run_id: str, payload: PaidActionRequest | None = None):
    experiment = store.experiment(run_id)
    if experiment is not None:
        require_current_baseline(experiment["baseline_run_id"])
    require_idle_cycle(experiment)
    try:
        from .paid_schedule import pause_state, start_scheduled_composite
        scheduled=(experiment or {}).get('result',{}).get('composite_schedule',{})
        from .paid_schedule import composite_active
        with store.connection() as connection:
            if composite_active(connection, run_id, scheduled):
                return {**scheduled, 'status': 'scheduled'}
        if pause_state(store, 'composite:' + run_id)['paused']:
            state = start_scheduled_composite(store, ai_service.provider, run_id, runtime=ai_service)
            return {**state, 'status': 'scheduled'}
        return WorkflowEngine(store, ai_service, run_id).generate_composite()
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.get("/api/candidates/{candidate_id}/preflight")
def candidate_preflight(candidate_id: str):
    try:
        approved, config, candidate, baseline = EvaluationRunner(store, ai_service).candidate_inputs(candidate_id)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    resume=EvaluationRunner(store,ai_service).candidate_resume_plan(candidate_id,manual_resume=True)
    return {"resume_plan":resume,"can_start":resume["can_resume"],"candidate_id": candidate["id"], "baseline_run_id": baseline["id"],
            "snapshot_id": baseline["dataset_version_id"], "question_count": len(approved),
            "evaluation_identity": baseline["judge"]["evaluation_identity"], "judge": baseline["judge"],
            "request_limits": baseline["judge"].get("execution_snapshot", {}).get("request_limits"), "config": config}


@app.post("/api/candidates/{candidate_id}/run", status_code=201, dependencies=[Depends(require_trusted_origin)])
def run_candidate(candidate_id: str, payload: PaidActionRequest | None = None):
    candidate = store.candidate(candidate_id)
    if candidate:
        experiment = store.experiment(candidate["experiment_id"])
        if experiment:
            require_current_baseline(experiment["baseline_run_id"])
            require_idle_cycle(experiment)
    runner = EvaluationRunner(store, ai_service)
    try:
        run_id, approved, config, candidate, baseline = runner.start_candidate(candidate_id,automatic=True,manual_resume=True)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    threading.Thread(target=contextvars.copy_context().run, args=(runner.execute_candidate,run_id, approved, config, candidate, baseline), daemon=True).start()
    return {"id": run_id, "candidate_id": candidate_id, "status": "running", "run_mode": "real", "data_source": "real"}


@app.post("/api/candidates/{candidate_id}/publish", status_code=201, dependencies=[Depends(require_trusted_origin)])
@evaluation_display
def publish_candidate(candidate_id: str, payload: PublishRequest):
    candidate = store.candidate(candidate_id)
    if candidate:
        experiment = store.experiment(candidate["experiment_id"])
        if experiment:
            require_current_baseline(experiment["baseline_run_id"])
    if payload.decision != "approved":
        raise HTTPException(status_code=422, detail="确认发布需要明确批准")
    try:
        require_gate_request_actor('gate3', payload.actor)
        return store.publish_candidate(candidate_id, payload.actor,
            delegated_review=payload.delegated_review.model_dump() if payload.delegated_review else None)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.post("/api/versions/{version_id}/rollback", dependencies=[Depends(require_trusted_origin)])
@evaluation_display
def rollback_version(version_id: str, payload: ReviewRequest):
    if payload.decision != 'approved':
        raise HTTPException(409, '回滚需要明确人工确认')
    try:
        return store.rollback_to(version_id, payload.actor)
    except KeyError:
        raise HTTPException(status_code=404, detail="Production version not found")
    except ValueError as error:
        raise HTTPException(409, str(error)) from error


@app.get("/api/tools")
def tools():
    return store.tools()


@app.get("/api/evaluations")
@evaluation_display
def evaluation_runs(page: int = Query(1, ge=1), limit: int = Query(50, ge=1, le=50), active_only: bool = False):
    return store.evaluation_history(page,limit,active_only=active_only)


from .followups import FollowupJobs
followup_jobs = FollowupJobs(store, ai_service)


@app.get('/api/evaluations/{run_id}/followups/{group}')
def followup_progress(run_id: str, group: Literal['review', 'max', 'high', 'low']):
    try:
        return followup_jobs.progress(run_id, group)
    except ValueError as error:
        raise HTTPException(409, str(error)) from error


@app.post('/api/evaluations/{run_id}/followups/{group}', dependencies=[Depends(require_trusted_origin)])
def start_followup(run_id: str, group: Literal['review', 'max', 'high', 'low']):
    try:
        return followup_jobs.start(run_id, group)
    except ValueError as error:
        raise HTTPException(409, str(error)) from error


@app.get("/api/evaluations/{run_id}")
@evaluation_display
@read_view()
def evaluation_run(run_id: str, light: bool = False, diagnosis_version: Literal['122f', '126b'] | None = None):
    if store.superseded_evaluation(run_id):raise HTTPException(status_code=404,detail='Evaluation run not found')
    run = store.evaluation_run(run_id, light=light)
    if run is None:
        raise HTTPException(status_code=404, detail="Evaluation run not found")
    run = persisted_evaluation_progress(run)
    if light:
        return run
    from . import verdict
    from .agent_inputs import baseline_bad_case_rows, prepare_baseline_rows
    use_final = verdict.uses_final(run['result'])
    cases = [{**row['result'], 'diagnostic_view': row['diagnostic_view']} for row in prepare_baseline_rows(run,
             [{'question_id': case['question_id'], 'result': case} for case in verdict.final_cases(store, run_id, use_final=use_final)])]
    if run['config'].get('run_target') == 'baseline':
        faults = baseline_case_faults(run, baseline_bad_case_rows(store, run, use_final=use_final), diagnosis_version)
        for case in cases:
            if case['question_id'] in faults:
                case['bad_case_fault'] = faults[case['question_id']]
    gate_inputs = verdict.gate_cases(store, run_id) if use_final else cases
    return {**run, "diagnostic_categories":DIAGNOSTIC_CATEGORIES,"product_diagnostics":product_diagnostics(store,run,cases), "dataset_snapshot": json.loads(run["dataset_snapshot_json"]), "cases": cases,"requires_policy_upgrade":requires_foundation_upgrade(run.get("judge",{})), "gate_details": gate_details(gate_inputs, run.get("result", {}).get("gates", {}).get("gates", []), statistics_version=run.get("judge", {}).get("gate_statistics_version"))}


@app.get('/api/evaluations/{run_id}/comparison-cases')
@evaluation_display
@read_view()
def comparison_cases(run_id: str):
    if store.superseded_evaluation(run_id):raise HTTPException(404, 'Evaluation run not found')
    from . import verdict
    with store.connection() as connection:
        run = connection.execute("SELECT id,status,dataset_version_id,judge_json,config_json FROM evaluation_runs WHERE id=?", (run_id,)).fetchone()
        if run is None:raise HTTPException(404, 'Evaluation run not found')
        rows = connection.execute("""SELECT question_id,
            json_extract(result_json,'$.question') question,
            json_extract(result_json,'$.test_category') test_category
            FROM evaluation_case_results WHERE run_id=? ORDER BY id""", (run_id,)).fetchall()
        passed = verdict.final_verdicts(run_id, connection=connection)
    return {'id':run['id'], 'status':run['status'], 'dataset_version_id':run['dataset_version_id'],
            'judge':{'evaluation_identity':json.loads(run['judge_json']).get('evaluation_identity')},
            'config':json.loads(run['config_json']),
            'cases':[{**dict(row), 'passed': passed.get(row['question_id'])} for row in rows]}


@app.get('/api/evaluations/{run_id}/cases/{question_id}')
@evaluation_display
@read_view()
def comparison_case(run_id: str, question_id: str, include_claim_coverage: bool = False):
    if store.superseded_evaluation(run_id):raise HTTPException(404, 'Evaluation run not found')
    from . import verdict
    with store.connection() as connection:
        run = connection.execute('SELECT status,dataset_version_id,dataset_snapshot_json,config_json FROM evaluation_runs WHERE id=?', (run_id,)).fetchone()
    case = store.evaluation_case_result(run_id, question_id) if run else None
    if case is None:raise HTTPException(404, 'Saved case not found')
    stored_verdict = verdict.case_record(store, run_id, question_id)
    if stored_verdict:
        case = verdict.decision_case(case, stored_verdict, stored_verdict['final_passed'])
    snapshot = json.loads(run['dataset_snapshot_json'])
    question = next((row for row in snapshot.get('questions', []) if (row.get('id') or row.get('question_id')) == question_id), {})
    if not case.get('diagnostic_view'):
        from .agent_inputs import prepare_baseline_rows
        prepared = prepare_baseline_rows({'dataset_snapshot_json':run['dataset_snapshot_json'], 'config':json.loads(run['config_json'])}, [{'question_id':question_id, 'result':case}])[0]
        case = {**case, 'diagnostic_view':prepared['diagnostic_view']}
    notes = independent_case_notes(run_id, run['dataset_version_id'], question, case) if run['status'] == 'completed' else []
    detail = ({**stored_verdict, 'samples': [{k: v for k, v in s.items() if k != 'case'}
                                          for s in stored_verdict['samples']]}
              if stored_verdict else None)
    coverage = {}
    if include_claim_coverage:
        from .evidence_roles import saved_claim_coverage
        coverage = {'dataset_version_id': run['dataset_version_id'],
                    'claim_coverage': saved_claim_coverage(run['dataset_version_id'], question, case)}
    return {'status':run['status'], 'case':case, 'independent_review_notes':notes, **coverage,
            **({'verdict': detail} if detail else {}), 'question':{key:question[key] for key in ('reference_answer','expected_response','business_requirements') if key in question}}


@app.post('/api/evaluations/{run_id}/stop', dependencies=[Depends(require_trusted_origin)])
def stop_evaluation(run_id: str):
    if store.evaluation_run(run_id) is None:
        raise HTTPException(status_code=404,detail='Evaluation run not found')
    store.request_evaluation_stop(run_id)
    return evaluation_run(run_id)


@app.get('/api/evaluations/{source_id}/judge-replay/preflight')
def judge_replay_preflight(source_id: str, judge_thinking: Literal['off','low','high','max'] | None = None, allow_new_questions: bool = False):
    try:return EvaluationRunner(store,ai_service).judge_replay_preflight(source_id,judge_thinking=judge_thinking,allow_new_questions=allow_new_questions)
    except (ValueError,KeyError) as error:raise HTTPException(409,str(error)) from error


class JudgeReplayRequest(BaseModel):
    judge_thinking: Literal['off','low','high','max'] | None = None
    allow_new_questions: bool = False


@app.post('/api/evaluations/{source_id}/judge-replay',status_code=201,dependencies=[Depends(require_trusted_origin)])
def judge_replay(source_id: str,payload: JudgeReplayRequest | None = None):
    try:
        runner=EvaluationRunner(store,ai_service)
        run_id,items,config=runner.start_judge_replay(source_id,judge_thinking=payload.judge_thinking if payload else None,allow_new_questions=bool(payload and payload.allow_new_questions))
    except (ValueError,KeyError) as error:raise HTTPException(409,str(error)) from error
    threading.Thread(target=contextvars.copy_context().run,args=(runner.execute_baseline,run_id,items,config),daemon=True).start()
    replay=(store.evaluation_run(run_id,light=True) or {}).get('result',{}).get('judge_replay',{})
    return {'id':run_id,'status':'running','execution_kind':'judge_only_baseline','generation_calls':len(replay.get('new_question_ids') or []),'new_question_ids':replay.get('new_question_ids') or []}


class DiagnosticBatchRequest(BaseModel):
    question_ids: list[str] | None = None
    expected_binding: str
    authorization_id: str | None = None
    max_calls: int
    budget_yuan: float | None = None
    price_snapshot: dict | None = None


@app.get('/api/evaluations/{run_id}/diagnostic-plan')
def get_diagnostic_plan(run_id: str):
    from .evidence_resolver import diagnostic_plan
    try:return diagnostic_plan(store,run_id)
    except ValueError as error:raise HTTPException(409,str(error)) from error


@app.post('/api/evaluations/{run_id}/resolve-diagnostics',dependencies=[Depends(require_trusted_origin)])
def resolve_diagnostic_batch(run_id: str,payload: DiagnosticBatchRequest):
    from .evidence_resolver import execute_diagnostic_batch
    try:
        return execute_diagnostic_batch(store,run_id,ai_service,question_ids=payload.question_ids,expected_binding=payload.expected_binding,
            authorization_id=payload.authorization_id,max_calls=payload.max_calls,budget_yuan=payload.budget_yuan,price_snapshot=payload.price_snapshot)
    except (ValueError,KeyError,TypeError,RuntimeError) as error:raise HTTPException(409,str(error)) from error


@app.get('/api/evaluations/{run_id}/cases/{question_id}/diagnostic-evidence')
def diagnostic_evidence_preflight(run_id: str,question_id: str):
    from .evidence_resolver import resolve_persisted
    from .diagnostics import _current_corpus
    run=store.evaluation_run(run_id)
    if not run:raise HTTPException(404,'Run not found')
    chunks,fingerprint=_current_corpus({'corpus_fingerprint':json.loads(run['dataset_snapshot_json'])['corpus_fingerprint']}, historical=True)
    try:return resolve_persisted(store,run_id,question_id,chunks,fingerprint)
    except ValueError as error:raise HTTPException(409,str(error)) from error


@app.post('/api/evaluations/{run_id}/cases/{question_id}/resolve-diagnostics',dependencies=[Depends(require_trusted_origin)])
def resolve_diagnostics(run_id: str,question_id: str,payload: PaidActionRequest | None = None):
    from .evidence_resolver import resolve_persisted
    from .diagnostics import _current_corpus
    run=store.evaluation_run(run_id)
    if not run:raise HTTPException(404,'Run not found')
    chunks,fingerprint=_current_corpus({'corpus_fingerprint':json.loads(run['dataset_snapshot_json'])['corpus_fingerprint']})
    try:return resolve_persisted(store,run_id,question_id,chunks,fingerprint,semantic=ai_service.resolve_diagnostic,persist=True)
    except ValueError as error:raise HTTPException(409,str(error)) from error


@app.post('/api/evaluations/{source_id}/replay', dependencies=[Depends(require_trusted_origin)])
def replay_evaluation(source_id: str, payload: PaidActionRequest | None = None):
    try:
        runner = EvaluationRunner(store, ai_service)
        run_id, items, executions = runner.start_replay(source_id)
    except ValueError as error:
        raise HTTPException(409, str(error)) from error
    threading.Thread(target=runner.execute_replay, args=(run_id, items, executions), daemon=True).start()
    return {'id': run_id, 'status': 'running', 'execution_kind': 'answer_replay', 'release_eligible': False}


def require_baseline_corpus():
    if corpus_manager.state():
        snapshots = store.dataset_snapshots()
        if not snapshots or snapshots[0]['snapshot'].get('corpus_fingerprint') != manifest_identity(current_manifest()):
            raise ValueError('Corpus 已变化；请基于当前知识库重新生成并确认 Golden 测试集')


@app.get('/api/evaluation/preflight')
def baseline_preflight(resume_source_id: str | None = None):
    try:
        require_baseline_corpus()
    except ValueError as error:
        return {'can_start':False,'can_resume':False,'resume_source_id':None,'reason':str(error),'resume_reason':None}
    result=EvaluationRunner(store,ai_service).baseline_preflight(resume_source_id)
    return {**result,'entry_code_sha256':{name:hashlib.sha256(marshal.dumps(fn.__code__,0)).hexdigest() for name,fn in {
        'preflight':EvaluationRunner.baseline_preflight,'start_guard':GovernanceStore.validate_evaluation_start,
        'resume_guard':GovernanceStore.validate_evaluation_resume}.items()}}


class BaselineRunRequest(BaseModel):
    resume_source_id: str | None = None
    fresh: bool = False
    unattended_chain: bool = False


@app.post("/api/evaluations/run", status_code=201, dependencies=[Depends(require_trusted_origin)])
def start_evaluation(payload: BaselineRunRequest | None = None):
    runner = EvaluationRunner(store, ai_service)
    try:
        require_baseline_corpus()
        if not payload or not (payload.fresh or payload.resume_source_id):
            raise ValueError('请显式指定fresh:true或resume_source_id，禁止隐式恢复历史任务')
        if payload.fresh and payload.resume_source_id:
            raise ValueError('fresh与resume_source_id不能同时指定')
        source_id = payload.resume_source_id if payload else None
        if payload.unattended_chain:
            from .baseline_chain import chain_status, restore_initial_config
            from .paid_schedule import unattended_authorization
            if not payload.fresh or source_id or not unattended_authorization(store).get('enabled'):
                raise ValueError('新版本串联须显式fresh和无人值守授权')
            if chain_status(store):
                raise ValueError('已有串联记录，请查看或续接原记录，不重复付费启动')
            restore_initial_config(store)
        run_id, approved, config = runner.start_baseline(source_id,automatic=True)
        if payload.unattended_chain:
            from .baseline_chain import arm_chain
            arm_chain(store,run_id)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    threading.Thread(target=contextvars.copy_context().run, args=(runner.execute_baseline,run_id, approved, config), daemon=True).start()
    return {"id": run_id, "status": "running", "run_mode": "real", "data_source": "real"}


@app.post("/api/preview", dependencies=[Depends(require_trusted_origin)])
@evaluation_display
def preview(payload: PreviewRequest):
    result = ai_service.preview(payload.question)
    return record_preview(payload.question, result)


def record_preview(question, result):
    baseline = result.get("baseline", {})
    if result.get("mode") in {"live", "local"} and not result.get("fallback_reason"):
        event = store.record_monitoring_event(question=question, answer=baseline.get("answer", ""), bad_case=False, severity="ordinary", determinable=False, source={"production_version_id": baseline["version"], "production_config": baseline["config"], "corpus_fingerprint": baseline.get("corpus_fingerprint")} if baseline.get("version") and baseline.get("config") else None, metrics={key: baseline.get(key) for key in ("stages", "token_usage", "estimated_cost", "cost_estimation", "ttft_ms", "retrieval_trace", "latency_ms", "input_tokens", "output_tokens")})
        result["monitoring_event_id"] = event["id"]
    return result


@app.post("/api/preview/stream", dependencies=[Depends(require_trusted_origin)])
def preview_stream(payload: PreviewRequest):
    from queue import Queue, Empty
    events = Queue()
    def produce():
        try:
            baseline = ai_service.baseline_preview(payload.question, on_token=lambda text: events.put({"type": "reset"} if text is None else {"type": "delta", "text": text}))
            result = {"baseline": baseline, "mode": baseline.get("mode"), "model": baseline.get("model"), "latency_ms": baseline.get("latency_ms"), "fallback_reason": baseline.get("fallback_reason")}
            events.put({"type": "done", "result": light_value(record_preview(payload.question, result))})
        except Exception:
            # Never send provider bodies or internal paths to the browser.
            events.put({"type": "error", "message": "回答服务暂时不可用，请重试"})
        finally:
            events.put(None)
    threading.Thread(target=contextvars.copy_context().run, args=(produce,), daemon=True).start()
    def frames():
        while True:
            try: event = events.get(timeout=10)
            except Empty:
                yield ": waiting\n\n"
                continue
            if event is None: break
            yield "data: " + json.dumps(event, ensure_ascii=False) + "\n\n"
    return StreamingResponse(frames(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.api_route("/api/source-pdf", methods=["GET", "HEAD"])
def source_pdf(name: str):
    from .corpus import DOCUMENTS_DIR
    path = local_source_pdf(DOCUMENTS_DIR, name)
    return FileResponse(path, media_type="application/pdf")


def local_source_pdf(directory: Path, name: str) -> Path:
    root = directory.resolve()
    path = (root / name).resolve()
    if Path(name).name != name or not path.is_relative_to(root) or path.suffix.lower() != ".pdf" or not path.is_file():
        raise HTTPException(status_code=404, detail="说明书 PDF 不存在")
    return path


@app.get("/api/source-page")
def source_page(page: Annotated[int, Query(ge=1)], document_id: str = "", name: str = ""):
    import pymupdf

    with CORPUS_LOCK:
        documents = corpus.documents()
        document = next((item for item in documents if document_id and item["id"] == document_id), None)
        if document and name and document.get("name") != name:
            raise HTTPException(status_code=404, detail="引用文档与本地记录不一致")
        if not document and name:
            matches = [item for item in documents if item.get("name") == name]
            if len(matches) == 1:
                document = matches[0]
        source_name = document.get("name") if document else name
        directory = UPLOADS_DIR if document and document.get("storage") == "uploads" else DOCUMENTS_DIR
        path = local_source_pdf(directory, source_name or "")
        try:
            with pymupdf.open(path) as pdf:
                if page > len(pdf):
                    raise HTTPException(status_code=404, detail="PDF 未记录该页")
                source = pdf[page - 1]
                zoom = min(2, 1600 / max(source.rect.width, source.rect.height))
                image = source.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False).tobytes("png")
        except (OSError, ValueError, RuntimeError) as error:
            raise HTTPException(status_code=422, detail="本地 PDF 无法渲染") from error
    return Response(image, media_type="image/png", headers={"Cache-Control": "no-store"})


@app.get("/api/release-review")
def release_review(candidate_id: str | None = None):
    from .release_view import release_review_view
    return release_review_view(store, candidate_id)


@app.post("/api/preview/baseline", dependencies=[Depends(require_trusted_origin)])
@evaluation_display
def preview_baseline(payload: PreviewRequest):
    return ai_service.baseline_preview(payload.question)


@app.post("/api/preview/candidate", dependencies=[Depends(require_trusted_origin)])
@evaluation_display
def preview_candidate(payload: PreviewRequest):
    return ai_service.candidate_preview(payload.question)


@app.post("/api/preview/scheme", dependencies=[Depends(require_trusted_origin)])
@evaluation_display
def preview_scheme(payload: SchemePreviewRequest):
    scheme_id = payload.scheme_id
    if scheme_id == "baseline":
        identity = store.current_baseline_identity()
        run = store.evaluation_run(identity["current_baseline_id"]) if identity["current_baseline_id"] else None
        if not run:
            raise HTTPException(status_code=404, detail="Baseline not found")
        config, version, source = run["config"], run["id"], "baseline"
    else:
        candidate = store.candidate(scheme_id)
        version_row = next((row for row in store.production_versions() if row["id"] == scheme_id), None)
        if candidate:
            config, version, source = candidate["config"], candidate["id"], "candidate"
        elif version_row:
            config, version, source = version_row["config"], version_row["id"], "production"
        else:
            raise HTTPException(status_code=404, detail="Scheme not found")
    try:
        if source == 'candidate':
            owner = store.experiment(candidate['experiment_id'], light=True)
            base = store.evaluation_run(owner['baseline_run_id'], light=True)
            execution = store.evaluation_run(candidate.get('result', {}).get('evaluation_run_id'), light=True)
            frozen = (base or {}).get('dataset_snapshot', {}).get('corpus_fingerprint')
            bound = require_knowledge_binding((execution or {}).get('config', {}), frozen)
        elif source == 'production':
            bound = version_row.get('snapshot', {}).get('knowledge_identity')
        else:
            frozen = json.loads(run['dataset_snapshot_json']).get('corpus_fingerprint')
            bound = require_knowledge_binding(config, frozen)
        result = ai_service.answer(payload.question, {**config, **({'knowledge_identity': bound} if bound else {})})
    except ProviderIdentityError as error:
        raise HTTPException(409, str(error)) from error
    return {"pipeline": source, "question": payload.question, "scheme_id": scheme_id, "version": version, "config": config, "status": "completed", **result, "evidence": result["retrieval"], "fallback_reason": None}


class BaselineDesignationRequest(BaseModel):
    baseline_run_id: str
    comparison_run_id: str
    actor: str
    reason: str


@app.post('/api/baseline-designation', dependencies=[Depends(require_trusted_origin)])
def designate_baseline(payload: BaselineDesignationRequest):
    try:
        return store.designate_baseline(payload.baseline_run_id, payload.comparison_run_id, payload.actor, payload.reason)
    except ValueError as error:
        raise HTTPException(409,str(error)) from error


def require_idle_cycle(experiment):
    from .optimization_cycle import cycle_occupied
    if cycle_occupied(store, experiment):
        raise HTTPException(409,'优化批次正在运行，请等待批次结束')


@app.post('/api/experiments/{run_id}/run-cycle', status_code=201, dependencies=[Depends(require_trusted_origin)])
def run_optimization_cycle(run_id: str, current_round_only: bool = False, *,
                           target: Literal['cycle', 'release'] | None = None, candidate_id: str | None = None):
    if (current_round_only and (candidate_id or target == 'release')) or (candidate_id and target == 'release'):
        raise HTTPException(422, '请只指定一个运行范围')
    scope = 'current_round' if current_round_only else 'candidate' if candidate_id else target
    try:
        return WorkflowEngine(store, ai_service, run_id).start(scope, candidate_id=candidate_id)
    except ValueError as error:
        raise HTTPException(409, str(error)) from error


@app.post('/api/experiments/{run_id}/stop-cycle', dependencies=[Depends(require_trusted_origin)])
def stop_optimization_cycle(run_id: str):
    from .optimization_cycle import request_cycle_stop
    try:return request_cycle_stop(store,run_id)
    except ValueError as error:raise HTTPException(404,str(error)) from error


class SkipCandidateRequest(BaseModel):
    actor: str = Field(min_length=1, max_length=200)
    reason: str = Field(default='用户跳过未运行方案', min_length=1, max_length=500)


@app.post('/api/candidates/{candidate_id}/skip', dependencies=[Depends(require_trusted_origin)])
def skip_candidate(candidate_id: str, payload: SkipCandidateRequest):
    try:
        return store.skip_candidate(candidate_id, payload.actor, payload.reason)
    except ValueError as error:
        raise HTTPException(409, str(error)) from error
