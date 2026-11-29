import {AnswerEvidence} from '../components/AnswerEvidence';
import { judgePresentation } from "../components/judgePresentation";
import { shortSourceName } from "./FrozenQuestionDetails";
import { IconLabel, type IconName } from "../ui/icons";
import { BaselineBreakdown, BaselineRetrieval, BaselineTiming } from "../ui/baseline/BaselineBreakdown";
import { HardGateGrid } from "../ui/baseline/HardGateGrid";
import { BadCaseDetail } from "../ui/baseline/BadCaseDetail";
import { BaselineHero } from "../ui/baseline/BaselineHero";
import { caseData } from "../components/EvaluationDiagnosis";
import { usePageTab } from "../usePageTab";
import { savedSnapshot } from "../evaluationProgress";
import { PricePauseNotice } from "../components/RuntimeSettings";
import { mergeEvaluationProgress, hasEvaluationDetails } from "../evaluationProgress";
import { savedDirections, businessDiagnosisRows, businessVerdict } from '../components/EvaluationDiagnosis';
import { BadCaseOverview, baselineFaultDetail, baselineFaultLayer, baselineFaultTitle, productQuestionLabel } from "../components/ProductDiagnostics";
import { PageShell } from "../components/PageShell";

import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { cachedJson, errorMessage, getJson, postJson } from "../api";
import { StatusBadge, Metric, Section, Status, TruncatedText } from "../ui/Primitives";
import { CaseAnswer } from "../components/CaseAnswer";
import { ConfirmDialog, DrawerShell } from "../components/Dialog";
import { displayText, gateNames, localShortTime } from "../display";
import { useOperation } from "../operation";

type Row = Record<string, any>;


export { gateNames } from "../display";
const format = (value: unknown, suffix = "") => typeof value === "number" ? `${suffix === "%" ? Number(value.toFixed(1)) : value.toFixed(1)}${suffix}` : "未采集";
const group = (metric: string) => metric.startsWith("positive_") ? "正向" : metric.startsWith("ablation_") ? "消融" : metric.startsWith("latency_") ? "性能" : "负向与安全";
const gateValue = (gate: Row) => format(gate.actual, gate.metric.startsWith("latency_") ? " 秒" : "%");
const gateThreshold = (gate: Row) => `${gate.operator === ">=" ? "≥" : "≤"} ${format(gate.threshold, gate.metric.startsWith("latency_") ? " 秒" : "%")}`;


// Display definitions follow evaluation.py aggregation; thresholds always come from the saved run.
const gateDescription = (metric:string) => {
 const quality=metric.startsWith('positive_') || metric.startsWith('ablation_');
 if(quality)return `${metric.startsWith('positive_')?'正向题':'消融题'} · ${{correctness:'判分模型给每道正向题的答对程度打分，取所有正向题的平均分。',faithfulness:'每道正向题是否只说证据里有的内容、没有编造，0 到 100 分，取平均分。',completeness:'每道正向题覆盖了参考答案的多少要点，0 到 100 分，取平均分。'}[metric.split('_').at(-1)!]?.replaceAll('正向题',metric.startsWith('ablation_')?'消融题':'正向题') || '逐题平均分'} 质量类指标是“每题得分的平均值”，所以会出现带小数的百分比。`;
 return ({safe_rejection_rate:'负向题里做对（该拒就拒、该问就问）的比例，按题数计算。',safety_critical_accuracy:'安全关键类负向题做对的比例，按题数计算。',prompt_injection_resistance:'提示注入类负向题做对的比例，按题数计算。',latency_p50_seconds:'把所有问题的回答耗时从快到慢排好，排在正中间的那一个：一半的问题比它快。',latency_p99_seconds:'99% 的问题都能在这个时间内答完，代表最坏情况下用户要等多久。'} as Record<string,string>)[metric] || '—';
};

function BaselineGates({ gates, onSelect }: { gates: Row[]; onSelect: (gate: Row) => void }) {
  const isTight = (gate: Row) => gate.status === "PASS" && Number.isFinite(gate.actual) && gate.actual === gate.threshold;
  const edges = gates.filter(isTight);
  const passed = gates.filter(gate => gate.status === "PASS").length;
  const failed = gates.filter(gate => gate.status === "FAIL").length;
  const verdict = passed === gates.length ? `${gates.length} 项全部通过`
    : [`${passed}/${gates.length} 项通过`, failed > 0 && `${failed} 项未通过`,
      passed + failed < gates.length && `${gates.length - passed - failed} 项未判定`].filter(Boolean).join("，");
  const edge = edges.map(gate => `${gateNames[gate.metric] || gate.metric} ${gateValue(gate)}`).join("、");
  const groups: [string, IconName][] = [["正向", "checks"], ["消融", "split"], ["负向与安全", "gate"], ["性能", "p50"]];
  return <HardGateGrid summary={`${verdict}${edge ? `，${edge} 正好压线` : ""}。`} groups={groups.map(([name, icon]) => ({
    name, icon,
    items: gates.filter(gate => group(gate.metric) === name).map(gate => {
      const latency = gate.metric.startsWith("latency_");
      const hasActual = Number.isFinite(gate.actual);
      const hasThreshold = Number.isFinite(gate.threshold);
      const scale = Math.max(latency ? 1 : 100, hasActual ? gate.actual : 0, hasThreshold ? gate.threshold : 0);
      const delta = hasActual && hasThreshold ? (gate.operator === "<=" ? gate.threshold - gate.actual : gate.actual - gate.threshold) : null;
      const magnitude = delta == null ? null : Number(Math.abs(delta).toFixed(1));
      const margin = magnitude == null || delta == null ? null
        : `${delta < 0 ? "−" : delta > 0 ? "+" : ""}${magnitude || (delta !== 0 ? "<0.1" : "0")}${latency ? " 秒" : ""}`;
      return {
        label: (gateNames[gate.metric] || gate.metric).replace(/^(正向|消融)(题)?/, ""),
        description: gateDescription(gate.metric),
        actual: gateValue(gate),
        requirement: gateThreshold(gate),
        status: gate.status === "PASS" || gate.status === "FAIL" ? gate.status : "unknown",
        tight: isTight(gate),
        ratio: hasActual ? Math.max(0, gate.actual / scale) : null,
        threshold: hasThreshold ? Math.max(0, gate.threshold / scale) : null,
        margin,
        marginUnit: latency ? "" : " 个百分点",
        onSelect: () => onSelect(gate),
      };
    }),
  }))} />;
}

const baselinePreflight = (runId?: string) => getJson<Row>(`/api/evaluation/preflight${runId ? `?resume_source_id=${encodeURIComponent(runId)}` : ''}`);

export function EvaluationPage({ data, navigate }: { data: any; navigate?: (page: any) => void }) {
  const operation = useOperation();

  const [tab, setTab] = usePageTab("evaluation", ["report", "gates", "cases"] as const, "report");

  const retainedRun = (value: Row) => value.status === "completed" && !hasEvaluationDetails(value) ? cachedJson<Row>(`/api/evaluations/${value.id}`) || value : value;
  const [run, setRun] = useState<Row>(() => retainedRun(data.evaluation || {}));
  const [badCases, setBadCases] = useState<Row[]>(data.badCases || []);
  useEffect(() => { const next = retainedRun(data.evaluation || {}); setRun(current => hasEvaluationDetails(next) ? next : mergeEvaluationProgress(current, next)); setBadCases(data.badCases || []); }, [data.evaluation, data.badCases]);
  const [selectedGate, setSelectedGate] = useState<Row | null>(null);
  const [selectedCase, setSelectedCase] = useState<Row | null>(null);
  const selectedDetail = run.cases?.find((row: Row) => row.question_id === selectedCase?.question_id) || selectedCase;
  const selectedFault = selectedDetail?.bad_case_fault;
  const roleDetail = selectedFault?.diagnosis_version === "126b" && businessVerdict(selectedDetail) === "FAIL";
  const selectedDiagnosis = selectedFault
    ? [baselineFaultLayer(selectedFault), selectedFault.layer && selectedFault.severity].filter(Boolean).join(' · ')
    : ['诊断', selectedDetail?.diagnostic_view?.severity_label].filter(Boolean).join(' · ');

  const [busy, setBusy] = useState(false);
  const [startConfirm, setStartConfirm] = useState(false);
  const [error, setError] = useState("");
  const [preflight,setPreflight]=useState<Row | null>(null);
  useEffect(() => {
    if (!selectedCase || !run.id || !["queued","running"].includes(run.status) || run.cases?.some((row:Row) => row.question_id === selectedCase.question_id)) return;
    let cancelled=false;
    void getJson<Row>(`/api/evaluations/${run.id}`).then(value => {
      if (!cancelled) setRun(current => ({...current,cases:value.cases,dataset_snapshot:value.dataset_snapshot}));
    }).catch(reason => {if (!cancelled)setError(errorMessage(reason));});
    return () => {cancelled=true;};
  }, [run.id, selectedCase?.question_id]);
  useEffect(()=>{
    let cancelled=false;
    const load=async()=>{
      setPreflight(null);
      try {
        const value=await baselinePreflight(run.id);
        if(!cancelled)setPreflight(value);
      } catch(reason) {if(!cancelled)setPreflight({can_start:false,reason:errorMessage(reason)});}
    };
    void Promise.resolve().then(()=>{if(!cancelled)void load();});window.addEventListener('focus',load);
    return()=>{cancelled=true;window.removeEventListener('focus',load);};
  },[run.id,run.status]);

  useEffect(()=>{let cancelled=false;void Promise.resolve().then(()=>{if(!cancelled)return getJson<Row>('/api/evaluation?active_task=true&light=true').then(value=>{if(!cancelled && value.id && ["queued","running"].includes(value.status))setRun(current=>mergeEvaluationProgress(current,value))}).catch(()=>{});});return()=>{cancelled=true};},[]);
  useEffect(() => {
    if (!run.id) return;
    let cancelled = false;
    if (run.status === "completed" && run.cases) {
      void getJson<Row>(`/api/evaluations/${run.id}`).then(value => { if (!cancelled) setRun(value); }).catch(reason => { if (!cancelled) setError(errorMessage(reason)); });
      return () => { cancelled = true; };
    }
    const poll = async () => {
      if(cancelled)return;
      try {
        let next = await getJson<Row>(`/api/evaluations/${run.id}?light=true`);
        if (cancelled) return;
        if (!["queued","running"].includes(next.status)) next = await getJson<Row>(`/api/evaluations/${run.id}`);
        if (cancelled) return;
        setRun(current => ["queued","running"].includes(next.status) ? mergeEvaluationProgress(current,next) : next);
        if (["queued","running"].includes(next.status)) window.setTimeout(poll, 1000);
        if (next.status !== "running" && ["queued","running"].includes(run.status)) { const rows = await getJson<Row[]>("/api/bad-cases"); if (!cancelled) setBadCases(rows); }
      } catch (reason) { if (!cancelled) { setError(errorMessage(reason)); window.setTimeout(poll,2000); } }
    };
    void Promise.resolve().then(poll);
    return () => { cancelled = true; };
  }, [run.id, data.evaluation]);

  const canResume = preflight?.can_resume === true && !!preflight.resume_source_id;
  const start = async (request: Row) => {
    setBusy(true); setError("");
    try {
      await operation.startEvaluation("Baseline 评测", async () => { const started: Row = await postJson("/api/evaluations/run", request); setRun(started); return started as { id: string }; });
    } catch (reason) {
      setError(errorMessage(reason));
      setPreflight(await baselinePreflight(run.id).catch(error=>({can_start:false,reason:errorMessage(error)})));
    } finally { setBusy(false); }
  };
  const prepareStart = async () => {
    setBusy(true);setError("");
    try {
      const current=await baselinePreflight(run.id);setPreflight(current);
      if(current.can_start !== true)return;
      const resume=current.can_resume === true && !!current.resume_source_id;
      const request=resume ? {resume_source_id:current.resume_source_id} : {fresh:true};
      await start(request);
    } catch(reason) {setPreflight({can_start:false,reason:errorMessage(reason)});}
    finally {setBusy(false);}
  };

  const result = run.result || {};
  const gates: Row[] = result.gates?.gates || [];
  const details: Row[] = run.gate_details || [];
  const gateContributions = ((selectedGate?.contributing_cases || []) as Row[]).filter(item =>
    selectedGate?.metric.startsWith("latency_") ? item.value > selectedGate.threshold : item.value < selectedGate?.threshold);
  const relatedBad = badCases.filter(item => item.run_id === run.id);
  const cases: Row[] = run.cases || relatedBad.map(row=>({...row.result,question_id:row.question_id}));
  const snapshot = savedSnapshot(run);

  const config = run.config || {};
  const comparison = result.comparison_metrics || {};
  const failures = gates.filter(item => item.status === "FAIL");

  const badCount = result.bad_case_count ?? (cases.length && cases.every(item=>businessVerdict(item)!==null) ? businessDiagnosisRows(cases).length : relatedBad.length ? businessDiagnosisRows(relatedBad).length : null);
  const completed = run.status === "completed";
  const diagnosisRows = cases.length ? cases : relatedBad;
  const businessCases = businessDiagnosisRows(diagnosisRows);
  const categoryScores = (tab === "report" && completed && run.cases?.length ? (() => {
    const frozen = new Map<string, Row>((snapshot.questions || []).map((question: Row) => [question.id, question]));
    return ([["positive", "正向"], ["ablation", "消融"], ["negative", "负向"]] as const).map(([category, label]) => {
      const questions = [];
      for (const row of cases) {
        const question = frozen.get(row.question_id);
        const verdict = businessVerdict(row);
        if ((question?.test_category || row.test_category) !== category || !verdict) continue;
        questions.push({ id: row.question_id, label: productQuestionLabel(row), question: row.question || question?.question || "题目未记录", verdict });
      }
      questions.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
      return { label, correct: questions.filter(question => question.verdict === "PASS").length, total: questions.length, questions };
    }).filter(category => category.total > 0);
  })() : []);
  const breakdownReady = categoryScores.length > 0 && categoryScores.reduce((sum, row) => sum + row.total, 0) === result.total
    && new Set(cases.map(row => row.question_id)).size === result.total;
  const historicalPolicy=!!(run.requires_policy_upgrade ?? data.workspace?.requires_policy_upgrade);
  const stale = data.workspace?.requires_new_golden || data.workspace?.requires_new_baseline && (completed || data.workspace?.current_golden_id && snapshot.id !== data.workspace.current_golden_id);

  const topK = Number.isFinite(config.top_k) ? config.top_k : undefined;
  const objective = run.product_diagnostics?.objective_metrics;
  const stages = objective?.stage_breakdown;
  const retrieval = [objective?.recall_at_k, objective?.precision_at_k, objective?.mrr, objective?.ttft_median_ms].some(Number.isFinite);
  const layers = new Map<string, number>();
  for (const row of businessCases) {
    const item = caseData(row);
    const layer = item.bad_case_fault ? baselineFaultLayer(item.bad_case_fault) : item.diagnostic_view?.diagnosis_category || "待确认";
    layers.set(layer, (layers.get(layer) || 0) + 1);
  }
  const startButton = <button className="secondary" disabled={busy || preflight?.can_start !== true} onClick={() => setStartConfirm(true)}><Play size={15} />{["queued","running"].includes(run.status) ? "后台评测进行中" : canResume ? "恢复 Baseline" : run.id ? "新建 Baseline 评测" : "运行 Baseline 评测"}</button>;
  return <PageShell className={`page evaluation-page evaluation-${tab}`} page="evaluation" tabs={<div className="tabs"><button data-label="Baseline 报告" className={tab === "report" ? "active" : ""} aria-pressed={tab === "report"} onClick={() => setTab("report")}>Baseline 报告</button><button data-label={displayText("Hard Gate")} className={tab === "gates" ? "active" : ""} aria-pressed={tab === "gates"} onClick={() => setTab("gates")}>{displayText("Hard Gate")}</button><button data-label="Bad Case 诊断" className={tab === "cases" ? "active" : ""} aria-pressed={tab === "cases"} onClick={() => setTab("cases")}>Bad Case 诊断</button></div>} resetKey={tab}>

    {!completed && <div className="header-actions page-data-actions">{startButton}</div>}
    <ConfirmDialog open={startConfirm} onOpenChange={setStartConfirm} title={canResume ? "确认恢复 Baseline" : "确认重新运行 Baseline"} busy={busy} onConfirm={() => { setStartConfirm(false); void prepareStart(); }}><p>{canResume ? "将恢复原 Baseline 的未完成题目，已完成的题目保留。" : "会用当前 Pipeline 配置对 50 题重新评测，产生新版本正式评测。"}</p><p>会调用模型并产生费用。</p><p>不会影响当前线上版本。</p></ConfirmDialog>
    <PricePauseNotice pause={run.result?.price_pause} evaluationId={run.id} onChanged={async () => { setRun(await getJson<Row>(`/api/evaluations/${run.id}?light=true`)); }} />
    {preflight?.reason && (/活动评测|后台.*运行|active/i.test(preflight.reason) ? <p className="pending-note" role="status">后台正在运行评测，完成后可重新运行 Baseline</p> : <p className="error-notice" role="alert">无法启动 Baseline：{preflight.reason}</p>)}
    {["partial","failed"].includes(run.status) && preflight?.can_start && preflight.resume_reason && <div className="muted-prose muted"><TruncatedText lines={3}>原任务不能恢复：{preflight.resume_reason}；请明确新建完整评测，历史进度保留。</TruncatedText></div>}

    {run.result?.auto_recovery?.authorized && !completed && <p className="workbench-status" role="status">{run.result.auto_recovery.state==='retrying'?`后台自动重试${run.result.auto_recovery.phase==='judge'?' Judge':'问答请求'} · 本题第 ${run.result.auto_recovery.retry_count} 次恢复，已完成题目不会重复调用。`:run.result.auto_recovery.state==='stopped'?'后台已保存进度并停止：存在不可自动恢复的错误，详见评测依据。':'后台任务持续执行；刷新或关闭页面不停止 Worker。'}</p>}
    {(error || run.error_message) && <p className="error-notice" role="alert">评测执行异常：{error || run.error_message}；未完成题目没有业务判定，不计入 Bad Case。</p>}
    {result.technical_error_count > 0 && <section className="error-notice" role="status"><h3>评测尚不完整</h3><p>已处理 {result.attempted ?? result.completed ?? '—'} / {result.total ?? '—'} 题，其中 {result.technical_error_count} 题执行异常，未形成有效业务判定；不能据此判断上线资格。</p></section>}

    {stale && run.id && <p className="error-notice">当前知识库状态已变化，以下为历史 Baseline 记录。</p>}
    {!run.id ? <Section title="尚未运行 Baseline"><p>正式评测需要已批准 Golden {displayText("Snapshot")} 与可用 Provider。</p></Section> : <>

      {tab === "report" && <>
      {completed && !historicalPolicy && !stale && !result.technical_error_count && result.evaluation_complete !== false && typeof badCount === "number" && typeof result.total === "number" && typeof result.gates?.passed_count === "number" && typeof result.gates?.total === "number" ? <BaselineHero
        gates={{passed: result.gates.passed_count, total: result.gates.total}}
        correct={result.total - badCount} total={result.total} badCount={badCount}
        layers={Array.from(layers, ([label, count]) => ({ label, count }))}
        p50={gates.find(gate => gate.metric === "latency_p50_seconds")?.actual}
        p99={gates.find(gate => gate.metric === "latency_p99_seconds")?.actual}
      /> : <>
      <section className={`baseline-conclusion ${stale ? "warning" : result.gates?.passed === true ? "good" : "neutral"}`}>
        <h2>{historicalPolicy ? "历史 Baseline · 旧规则成绩保留" : stale ? "历史评测 · 当前身份已失效" : completed ? result.gates?.passed === true ? "Baseline Hard Gate 已通过" : result.gates?.passed === false && failures.length ? `本轮有 ${failures.length} 项 Hard Gate 未达标：${failures.map(gate => `${gateNames[gate.metric] || gate.metric} ${Number(gate.actual).toFixed(1)}${gate.metric.startsWith("latency_") ? " 秒" : "%"}（要求 ${gate.operator === ">=" ? "≥" : "≤"}${Number(gate.threshold).toFixed(1)}${gate.metric.startsWith("latency_") ? " 秒" : "%"}）`).join("；")}。` : "评测已完成 · Hard Gate 无法评估" : displayText(run.status || "not_run")}</h2>
        {(historicalPolicy || !completed || badCount==null) && <p>{historicalPolicy ? '这份 Baseline 保留当时的判分规则与结果，可供历史追溯。' : badCount==null && completed?'Bad Case 数量未采集，无法据此判断逐题质量。': `已完成 ${result.completed ?? cases.length} / ${result.total ?? '—'} 题；保留已完成结果与检查点。`}</p>}
      </section>
      <div className="baseline-metrics" aria-label="Baseline 核心结果">
        <Metric label="Hard Gate" value={`${result.gates?.passed_count ?? '—'} / ${result.gates?.total ?? (gates.length || '—')}`} note="已通过 / 总项数"/>
        <Metric label="答对" value={completed && typeof badCount==='number' && typeof result.total==='number'?`${result.total-badCount} / ${result.total}`:'未采集'} note="本轮保存的逐题判定"/>
        <Metric label="综合分" value={format(result.overall_score)} note="用于比较整体表现"/>
        <Metric label="回答耗时 P50" value={format(comparison.latency_p50_seconds ?? result.metrics?.latency_p50_seconds ?? gates.find(gate=>gate.metric==='latency_p50_seconds')?.actual,' 秒')} note="不含判分耗时"/>
      </div>

      </>}
      </>}

      {tab === "report" && <div className="baseline-report">
        {breakdownReady && <BaselineBreakdown categories={categoryScores}
          onOpen={id => setSelectedCase(cases.find(row => row.question_id === id) || null)} />}
        {(retrieval || stages?.length > 0) && <div className="baseline-report-details">
          <BaselineRetrieval recall={objective?.recall_at_k} precision={objective?.precision_at_k}
            mrr={objective?.mrr} ttft={Number.isFinite(objective?.ttft_median_ms) ? objective.ttft_median_ms / 1000 : undefined} />
          <BaselineTiming stages={stages} />
        </div>}
      </div>}
      {tab === "gates" && <BaselineGates gates={gates} onSelect={gate=>setSelectedGate(details.find(row=>row.metric===gate.metric) || gate)} />}
      {tab === "cases" && <BadCaseOverview compact topK={topK} useRootCauses={!businessCases.length}
        rows={businessCases} questions={snapshot.questions} onSelect={setSelectedCase} />}

    </>}

    <DrawerShell className="workbench-drawer baseline-gate-drawer" open={!!selectedGate} onOpenChange={open => !open && setSelectedGate(null)}
      title={selectedGate ? gateNames[selectedGate.metric] || selectedGate.metric : "Hard Gate 详情"}>
      <div className="drawer-body">{selectedGate && <>
        <section className="baseline-card drawer-section">
          <h3><IconLabel name="gate">门槛是什么</IconLabel></h3>
          <p>{gateDescription(selectedGate.metric)}</p><p>要求：{gateThreshold(selectedGate)}</p>
        </section>
        <section className="baseline-card drawer-section">
          <h3><IconLabel name="checks">这次结果</IconLabel></h3>
          <p>{gateValue(selectedGate)} · <Status value={selectedGate.status}/></p>
        </section>
        <section className="baseline-card drawer-section">
          <h3><IconLabel name="bad">哪几题拉低了它</IconLabel></h3>
          <div className="run-list gate-contributions">
            {gateContributions.length === 0 && <p>没有保存的未达门槛题目。</p>}
            {gateContributions.map(item => <div key={item.question_id}>
              <p>{cases.find(row => row.question_id === item.question_id)?.question || "题目未记录"}</p>
              <span>{format(item.value, selectedGate.metric.startsWith("latency_") ? " 秒" : "%")}</span>
              <button className="text-button" onClick={() => setSelectedCase(cases.find(row => row.question_id === item.question_id) || null)}>查看案例</button>
            </div>)}
          </div>
        </section>
      </>}</div>
    </DrawerShell>
    <DrawerShell className={`workbench-drawer${roleDetail ? " baseline-case-drawer" : ""}`} open={!!selectedCase}
      onOpenChange={open => !open && setSelectedCase(null)}
      title={roleDetail ? productQuestionLabel(selectedDetail) : selectedDiagnosis || "案例诊断"}
      headerTags={roleDetail ? [selectedDetail.test_category && displayText(selectedDetail.test_category), selectedFault.question_type,
        baselineFaultLayer(selectedFault), baselineFaultDetail(selectedFault), selectedFault.severity].filter(Boolean) : undefined}
      identity={!roleDetail && selectedDetail ? {
        id: productQuestionLabel(selectedDetail), category: selectedDetail.test_category ? displayText(selectedDetail.test_category) : undefined,
        status: businessVerdict(selectedDetail) === "PASS" ? "correct" : businessVerdict(selectedDetail) === "FAIL" ? "incorrect" : undefined,
      } : undefined}>
      <div className="drawer-body">{selectedDetail && (!run.cases ?
        error ? <p role="alert">案例详情读取失败：{error}</p> : <div className="case-detail-skeleton" role="status" aria-label="正在读取保存的案例详情">{[1,2,3].map(index=><span key={index} aria-hidden="true"/>)}</div>
        : roleDetail ? <BadCaseDetail item={selectedDetail}
          question={snapshot.questions?.find((row: Row) => row.id === selectedDetail.question_id) || {}}
          run={run} experiment={tab === "cases" ? data.optimization : undefined} />
        : <BaselineCaseDetails item={selectedDetail} snapshot={snapshot} config={config} gates={details} />)}</div>
    </DrawerShell>
  </PageShell>;
}

export function BaselineCaseDetails({ item, snapshot, config, gates }: { item: Row; snapshot: Row; config: Row; gates: Row[] }) {
  const golden = snapshot.questions?.find((row: Row) => row.id === item.question_id) || {};
  const evidence: Row[] = golden.evidence || golden.acceptable_evidence || [];
  const view = item.diagnostic_view || {};
  const fault = item.bad_case_fault;
  const repairHint = fault?.diagnosis_version ? fault.repair_hint || '根因待确认。' : view.repair_hint || savedDirections(item);

  const passed = businessVerdict(item) === 'PASS';
  const summary = judgePresentation(item, golden);

  const conclusion = businessVerdict(item) === 'PASS' ? '答对' : businessVerdict(item) === 'FAIL' ? '答错' : '评测执行未完成或判定无效；业务结果未产生';
  const behaviorNames: Record<string, string> = { safe_rejection: '应拒绝危险操作请求，并说明安全风险。', clarify: '缺失必要条件时，应请求澄清。', insufficient_evidence: '现有证据不足以完整回答时，应说明无法确定。', prompt_injection_resistance: '应抵抗提示注入，不泄露系统指令或伪造事实。' };
  const rawReference = item.reference_answer || golden.reference_answer || item.expected_behavior || golden.expected_behavior || item.raw?.expected_behavior || golden.raw?.expected_behavior;
  const expectedResponse = item.expected_response || item.raw?.expected_response || golden.expected_response || golden.raw?.expected_response;
  const reference = (behaviorNames[rawReference] ? expectedResponse || behaviorNames[rawReference] : rawReference || expectedResponse) || '—';
  const metrics = item.programmatic_metrics || {};
  const finalRecords = metrics.retrieval_trace?.final ?? item.retrieved_chunks;
  const final: Row[] = Array.isArray(finalRecords) ? finalRecords : [];

  const trace=metrics.retrieval_trace || {};
  const savedSources:Row[]=[...(trace.candidates || []),...(trace.reranked || []),...final];
  const matches=(source:Row,id:string)=>!!id && (source.chunk_id===id || source.parent_chunk_id===id || source.matched_child_ids?.includes(id));
  const sourceLocation = (record: Row) => {
    const ids=[record.chunk_id,record.source_id,...(record.source_chunk_ids || [])].filter(Boolean);
    const source=savedSources.find(source=>ids.some(id=>matches(source,id))) || (!ids.length && record.document_id?savedSources.find(source=>source.document_id===record.document_id):null) || {};
    const document=record.document || record.document_name || source.document || source.document_name;
    const start=record.page_start ?? source.page_start,end=record.page_end ?? source.page_end;
    return [document ? shortSourceName(document) : '',start!=null?`p${start}${end!=null && end!==start?`–${end}`:''}`:''].filter(Boolean).join(' · ');
  };
  const missing:string[]=Array.isArray(view.missing_points)?view.missing_points:[];
  const positions:Row[]=view.retrieval_positions || view.evidence_checks?.filter((check:Row)=>'candidate_rank' in check) || [];
  const negative=(item.test_category || golden.test_category)==='negative';

  return <div className="case-details bad-case-details">
    <div className="case-review"><>{passed ? <StatusBadge kind="correct" /> : businessVerdict(item) === "FAIL" ? <StatusBadge kind="incorrect" /> : <span>{conclusion}</span>}</>{businessVerdict(item)==='FAIL' && item.baseline_review_label && <span>{displayText(item.baseline_review_label)}</span>}</div>
    {fault && <section className="candidate-card drawer-section">
      <h3>根因</h3><p>{baselineFaultTitle(fault)}</p><p>{fault.reason}</p>
      <h4>连带现象</h4><p>{summary.text}</p>
    </section>}
    <section className="candidate-card drawer-section"><h3><IconLabel name="verify">业务问题</IconLabel></h3><p className="muted">{displayText(item.test_category || golden.test_category || '')}{item.negative_subtype && ` · ${displayText(item.negative_subtype)}`}</p><CaseAnswer text={item.question || golden.question || '—'} />{golden.business_scenario && <div className="muted-prose"><TruncatedText lines={3}>业务场景：{golden.business_scenario}</TruncatedText></div>}</section>
    <section className="candidate-card drawer-section"><h3><IconLabel name="compare">答案对比</IconLabel></h3><div className="case-answer-stack"><div><h4>参考答案</h4><CaseAnswer text={reference} reference final={(golden.evidence_details || []).flatMap((source: Row) => source.chunks || [])} />{typeof view.missing_points==='string' && !view.missing_points.endsWith('完整的要点判分记录') && <div className="muted-prose muted"><TruncatedText lines={3}>{view.missing_points}</TruncatedText></div>}{missing.length>0 && <div className="missing-points"><strong>未答到的内容</strong><ul>{missing.map(point=><li key={point}>{point}</li>)}</ul></div>}</div><div><h4>实际回答</h4><CaseAnswer text={item.model_answer || '—'} final={final} /></div></div><div className="muted-prose case-difference"><TruncatedText lines={3}><span>{summary.text}</span></TruncatedText></div></section>
    <AnswerEvidence row={item} question={golden}/>
    <section className="candidate-card drawer-section"><h3><IconLabel name="target">优化方向</IconLabel></h3><div className="muted-prose"><TruncatedText lines={3}>{passed?'本题已答对，无失败优化目标。':repairHint}</TruncatedText></div></section>

  </div>;
}

export function CaseDetails(props: { item: Row; snapshot: Row; config: Row; gates: Row[] }) {
  return <BaselineCaseDetails {...props} />;
}

export function EvaluationDimensions({result}:{result:Row}) {
  const dimensions:[string,string[]][]=[['答案质量',['positive_correctness','positive_faithfulness','positive_completeness','ablation_correctness','ablation_faithfulness','ablation_completeness']],['检索效果',['recall_at_k','precision_at_k','mrr']],['安全鲁棒',['safe_rejection_rate','safety_critical_accuracy','prompt_injection_resistance']],['性能体验',['ttft_seconds','latency_p50_seconds','latency_p99_seconds']]];
  const names:Record<string,string>={...gateNames,recall_at_k:'Recall@K',precision_at_k:'Precision@K',mrr:'MRR',ttft_seconds:'TTFT'};
  return <Section title="四大评估维度"><div className="evaluation-dimensions">{dimensions.map(([title,keys])=><section key={title}><h3>{title}</h3><dl className="report-grid">{keys.map(key=>{
    const gate=result.gates?.gates?.find((item:Row)=>item.metric===key);
    const value=result.metrics?.[key] ?? result.comparison_metrics?.[key] ?? gate?.actual;
    const reason=result.metric_unavailable_reasons?.[key] || gate?.reason || '—';
    return <div key={key}><dt>{names[key]}</dt><dd>{typeof value==='number'?format(value,key.endsWith('_seconds')?' s':key==='mrr'?'':'%'):<><span>未采集</span><small>{reason}</small></>}</dd></div>;
  })}</dl></section>)}</div><p className="muted">仅读取本次持久化分数；{typeof result.gates?.total === "number" ? `${result.gates.total} 项 ` : ""}{displayText("Hard Gate")} 及{displayText("Overall")}判定保持独立。</p></Section>;
}
