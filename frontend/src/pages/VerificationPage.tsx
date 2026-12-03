import {CitationDrawer} from '../components/CitationDrawer';
import {loadConversations} from "../conversations";
import {monitoringRecords, monitoringCitationCount, monitoringLabels, secondsText, type MonitoringLabel} from "../components/chatPresentation";
import { Icon, IconLabel } from "../ui/icons";
import { CountUp } from "../ui/CountUp";
import { LoadingSkeleton, Section, Status, TruncatedText } from "../ui/Primitives";
import {SavedAnswerComparison} from "../components/SavedAnswerComparison";
import { DataTable } from "../components/DataTable";
import { CaseAnswer } from "../components/CaseAnswer";
import { displayText, narrativeText, productionName, localShortTime } from "../display";
import { PageShell } from "../components/PageShell";
import { useContext, useEffect, useRef, useState } from "react";
import { preloadHistory } from "../listPreload";
import { detailJson, PageWarmupContext, useDetailPrefetch } from "../preload";
import { cachedJson, errorMessage, getJson, postJson } from "../api";
import { ConfirmDialog, DrawerShell } from "../components/Dialog";
import { savedSnapshot } from "../evaluationProgress";
import { AssistantPage, type ChatExample } from "./AssistantPage";
import type { Citation } from "../types";
import { useOperation } from "../operation";

export function VerificationPage({ data }: { data: any; onOpenCitation?: (citation: Citation) => void; onOpenDocument?: (name: string) => void }) {
  const pagesWarming = useContext(PageWarmupContext);
  const operation = useOperation();
  const [tab, setTab] = useState<"qa" | "compare" | "monitoring">(() => { const value = new URLSearchParams(location.hash.split("?")[1]).get("tab") || "compare"; return ["qa", "compare", "monitoring"].includes(value) ? value as "qa" | "compare" | "monitoring" : "compare"; }), [busy, setBusy] = useState(false), [error, setError] = useState(""), [monitoring, setMonitoring] = useState<any>(data.monitoring || {});
  const [questionId, setQuestionId] = useState(() => new URLSearchParams(location.hash.split("?")[1]).get("q") || undefined);
  useEffect(() => {
    const sync = () => {
      if (!location.hash.startsWith("#verification?")) return;
      const params = new URLSearchParams(location.hash.split("?")[1]);
      const next=params.get("tab");
      if (next === "qa" || next === "compare" || next === "monitoring") { setTab(next); setQuestionId(params.get("q") || undefined); }
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const onlineEvents = Array.isArray(monitoring.events) ? monitoring.events : null;
  const records = tab === "monitoring" ? monitoringRecords(onlineEvents || [], loadConversations()) : [];
  const hasLatency = records.some(row => secondsText(row.metrics?.latency_ms) !== "—");
  const hasCitations = records.some(row => monitoringCitationCount(row) !== null);
  const latencies = (onlineEvents || []).map((row: any) => row.metrics?.latency_ms)
    .filter((value: unknown): value is number => typeof value === "number" && Number.isFinite(value))
    .sort((a: number, b: number) => a - b);
  const middle = Math.floor(latencies.length / 2);
  const median = latencies.length % 2 ? latencies[middle] : (latencies[middle - 1] + latencies[middle]) / 2;
  const citationCounts: number[] = (onlineEvents || []).map(monitoringCitationCount).filter((count: number | null): count is number => count !== null);
  const citationRate = citationCounts.length ? `${Math.round(citationCounts.filter(count => count > 0).length / citationCounts.length * 100)}%` : "—";
  const [eventDetail, setEventDetail] = useState<any>(null);
  const [assessmentReason,setAssessmentReason]=useState("");
  const [assessmentSeverity,setAssessmentSeverity]=useState<"ordinary"|"critical">("ordinary");
  const [assessmentLabel, setAssessmentLabel] = useState<MonitoringLabel>();
  const [contextDetail, setContextDetail] = useState(false);
  const [agentConfirm, setAgentConfirm] = useState(false);
  const [triggerId, setTriggerId] = useState<string | null>(null);
  const [context, setContext] = useState<any>(null);
  const currentExperimentId = monitoring.current_experiment_id === undefined
    ? data.workspace?.current_experiment_id : monitoring.current_experiment_id;
  const triggers = (monitoring.triggers || []).filter((row: any) => !row.optimization_run_id || row.optimization_run_id === currentExperimentId);
  const trigger = triggers.find((row: any) => row.id === triggerId) || triggers[0];
  const contextId = trigger?.optimization_run_id;
  const selectedTrigger = useRef(trigger?.id); selectedTrigger.current = trigger?.id;
  const linkedContext = context?.id === contextId ? context : null;
  const currentContext = !!linkedContext && linkedContext.baseline_run_id === data.workspace?.current_baseline_id;
  const progress = monitoring.agent_progress;
  const canStartAgent = trigger?.status === "human_confirmed" && currentContext && linkedContext.status === "pending_agent" && !data.workspace?.baseline_unavailable_reason;
  useEffect(() => {
    setContext(contextId ? cachedJson(`/api/experiments/${encodeURIComponent(contextId)}`) || null : null);
    if (!contextId) return;
    let cancelled = false;
    void detailJson<any>(`/api/experiments/${encodeURIComponent(contextId)}`).then(value => { if (!cancelled) setContext(value); }).catch(reason => { if (!cancelled) setError(errorMessage(reason)); });
    return () => { cancelled = true; };
  }, [contextId]);

  useDetailPrefetch(triggers.filter((row: any) => row.optimization_run_id).map((row: any) => `/api/experiments/${encodeURIComponent(row.optimization_run_id)}`));
  const requests = useRef(0);
  useEffect(() => { setMonitoring(data.monitoring || {}); }, [data.monitoring]);
  useEffect(() => () => { requests.current++; }, []);
  const [citation,setCitation]=useState<Citation|null>(null);
  useEffect(() => { setCitation(null); setEventDetail(null); setContextDetail(false); setAgentConfirm(false); }, [tab]);
  const refresh = async () => { const ticket = ++requests.current; const value = await getJson<any>("/api/monitoring?page=1&limit=50").then(first => preloadHistory("/api/monitoring", first)); if (ticket === requests.current) setMonitoring(value); };
  const openEvent = (event: any, severity: "ordinary" | "critical" = "ordinary", label?: MonitoringLabel) => {
    setError("");
    setEventDetail(event);
    setAssessmentReason("");
    setAssessmentSeverity(severity);
    setAssessmentLabel(label);
  };
  const assess = async (event: any, bad_case: boolean, severity: "ordinary" | "critical", label?: MonitoringLabel) => {
    if (bad_case && !assessmentReason.trim()) return;
    setBusy(true);
    setError("");
    try {
      const saved = await operation.run("保存人工监控判定", () => postJson<any>(`/api/monitoring/events/${encodeURIComponent(event.id)}/assessment`, {bad_case, severity, label, reason: bad_case ? assessmentReason.trim() : undefined}));
      await refresh();
      if (label) setEventDetail(null);
      else if (saved?.event) setEventDetail((current: any) => current?.id === event.id ? saved.event : current);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  };
  const assessAnswer = (event: any, label: MonitoringLabel) => {
    if (label === "correct") void assess(event, false, "ordinary", label);
    else openEvent(event, label === "unsafe_answer" ? "critical" : "ordinary", label);
  };
  const confirm = async (trigger: any) => { setBusy(true); setError(""); try { await operation.run("确认 Optimization Trigger", () => postJson(`/api/monitoring/triggers/${trigger.id}/confirm`, { decision: "approved" })); await refresh(); } catch (reason) { setError(errorMessage(reason)); } finally { setBusy(false); } };
  const startAgent = async () => {
    if (!canStartAgent) return;
    const captured = trigger.id;
    setBusy(true); setError("");
    try {
      const result = await operation.run("启动监控 Agent Round 1", () => postJson<any>("/api/experiments/run", { trigger_id: captured }));
      if (selectedTrigger.current === captured) {
        if (result.id !== contextId) throw new Error("监控返回了不同实验上下文");
        setContext(result);
      }
      await refresh();
    } catch (reason) { if (selectedTrigger.current === captured) setError(errorMessage(reason)); }
    finally { setBusy(false); }
  };
  const exampleBaseline = data.evaluation;
  const exampleBaselineId = exampleBaseline?.id;
  const [exampleRun, setExampleRun] = useState<any>(() => exampleBaselineId ? cachedJson(`/api/evaluations/${encodeURIComponent(exampleBaselineId)}`) || null : null);
  const [exampleFailureId, setExampleFailureId] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    if (!exampleBaselineId || exampleBaseline.status !== "completed" || Array.isArray(exampleBaseline.cases)) return;
    setExampleFailureId(undefined);
    void getJson<any>(`/api/evaluations/${encodeURIComponent(exampleBaselineId)}`).then(run => {
      if (run.id !== exampleBaselineId) throw new Error("示例身份不匹配");
      if (!cancelled) setExampleRun(run);
    }).catch(() => { if (!cancelled) setExampleFailureId(exampleBaselineId); });
    return () => { cancelled = true; };
  }, [exampleBaselineId, exampleBaseline?.status]);
  const exampleSource = Array.isArray(exampleBaseline?.cases) ? exampleBaseline : exampleRun?.id === exampleBaselineId ? exampleRun : null;
  const examples = !data.workspace?.requires_new_golden && !data.workspace?.requires_new_baseline && !data.workspace?.baseline_unavailable_reason && data.workspace?.current_baseline_id === exampleBaselineId ? frozenChatExamples(exampleSource, data.workspace?.current_golden_id) : [];
  const examplesLoading = !!exampleBaselineId && exampleBaseline?.status === "completed" && !exampleSource && exampleFailureId !== exampleBaselineId;
  const markedEvents = (onlineEvents || []).filter((event: any) => event.determinable && event.bad_case);
  const candidatePoolCount = monitoring.candidate_pool_count ?? 0;
  const hasMarkedSeverity = markedEvents.some((event: any) => event.severity === "ordinary" || event.severity === "critical");
  const hasMarkedReason = markedEvents.some((event: any) => event.metrics?.human_assessment?.reason);
  const stats = [
    { icon: "verify", label: "问答量", value: onlineEvents?.length ?? "—" },
    { icon: "p50", label: "中位耗时", value: secondsText(median) },
    { icon: "cite", label: "引用率", value: citationRate },
    { icon: "bad", label: "人工标注的 Bad Case", value: onlineEvents ? markedEvents.length : "—" },
  ] as const;
  return <PageShell className={`page verification-page verification-${tab}`} page="verification" tabs={<div className="tabs"><button data-label="Before/After" aria-pressed={tab === "compare"} className={tab === "compare" ? "selected" : ""} onClick={() => setTab("compare")}>Before/After</button><button data-label="实时问答" aria-pressed={tab === "qa"} className={tab === "qa" ? "selected" : ""} onClick={() => setTab("qa")}>实时问答</button><button data-label="Monitoring" aria-pressed={tab === "monitoring"} className={tab === "monitoring" ? "selected" : ""} onClick={() => setTab("monitoring")}>Monitoring</button></div>} resetKey={tab}>
    {tab === "qa" && <AssistantPage examples={examples} examplesLoading={examplesLoading} examplesFailed={!!exampleBaselineId && exampleFailureId === exampleBaselineId} onAnswered={()=>{void refresh().catch(reason=>setError(errorMessage(reason)));}} events={monitoring.events} assessmentBusy={busy} onAssess={assessAnswer} badCases={data.badCases || []} onOpenBadCase={() => { location.hash = "evaluation"; }} onOpenCitation={setCitation} />}
    {tab === "qa" && error && !eventDetail && <p className="error-notice" role="alert">{error}</p>}
    {(tab === "compare" || !pagesWarming) && <div className="comparison-page-content" hidden={tab !== "compare"}><SavedAnswerComparison questionId={questionId} data={data} onOpenCitation={setCitation}/></div>}
    {tab === "monitoring" && <div className="monitoring-layout">
    <Section title={<IconLabel name="status">线上运行</IconLabel>}>
      <div className="monitoring-stats" aria-label="线上问答统计">{stats.map(({icon, label, value}) => <div key={label}>
        <IconLabel name={icon}>{label}</IconLabel>
        <strong className="ui-num">{typeof value === "number" ? <CountUp value={value}/> : value}</strong>
      </div>)}</div>
    </Section>
    <Section title={<IconLabel name="loop">线上问题闭环</IconLabel>}>
      <ol className="monitoring-loop">
        <li><h3><IconLabel name="verify">线上问答</IconLabel></h3><p>{onlineEvents ? <><strong>{onlineEvents.length}</strong> 条</> : "记录未读取"}</p></li>
        <li className="monitoring-marked"><h3><IconLabel name="checks">人工标注</IconLabel></h3>
          <p>{onlineEvents ? <><strong>{markedEvents.length}</strong> 条被标为有问题</> : "记录未读取"}</p>
          {onlineEvents && !markedEvents.length && <p className="ui-body-muted">暂无</p>}
        </li>
        <li className="monitoring-agent">
          <h3><IconLabel name="rounds">监控 Agent</IconLabel></h3>
        {progress ? <>
          <p className="monitoring-agent-progress">已累计 <strong>{progress.problem_count} / {progress.threshold}</strong></p>
          <p className="ui-body-muted">最近 {progress.window} 条已判定问答中，达到 {progress.threshold} 条问题或出现严重安全问题时，提醒人工启动。</p>
        </> : <p>尚无累计进度记录</p>}
        <div className="monitoring-triggers">{triggers.map((row: any) => <div key={row.id}>
          <div className="muted-prose"><TruncatedText lines={2}>{row.reason === "safety_critical_bad_case" ? "已记录严重安全问题" : /^recent_\d+_bad_cases>=\d+$/.test(row.reason || "") ? "已达到问题标注阈值" : narrativeText(row.reason || "原因未采集")}</TruncatedText></div>
          <Status value={row.status === "human_confirmed" ? "已人工确认" : row.status}/>
          <button className="text-button" aria-pressed={row.id === selectedTrigger.current} onClick={() => { setTriggerId(row.id); setContextDetail(true); }}>查看进化上下文</button>
          {row.status === "pending_human_confirm" && <button className="secondary small" disabled={busy} onClick={() => { setTriggerId(row.id); void confirm(row); }}>人工确认</button>}
        </div>)}</div>
        {trigger && <div className="monitoring-context">
          {linkedContext ? <p>{currentContext ? "当前 Baseline" : "历史上下文，只读"} · {linkedContext.status === "pending_agent" ? "待启动 Round 1" : `Agent 状态：${displayText(linkedContext.status)} · Round ${linkedContext.result?.round ?? linkedContext.rounds?.at(-1)?.round ?? "未记录"}`}</p>
            : contextId ? !error && <LoadingSkeleton label="正在读取关联上下文"/> : <p>尚未人工确认，未创建 Optimization 上下文。</p>}
        </div>}
        <button className="secondary small monitoring-start" disabled={busy || !canStartAgent} onClick={() => setAgentConfirm(true)}>
          {canStartAgent ? "启动此上下文 Agent · Round 1" : "启动监控 Agent"}
        </button>
        </li>
        <li className="monitoring-pool"><h3><IconLabel name="golden">进入考卷候选池</IconLabel></h3>
          <p><strong>{candidatePoolCount}</strong> 道</p>
          {candidatePoolCount === 0 && <p className="ui-body-muted">尚无线上问题回流</p>}
        </li>
      </ol>
    </Section>
    {error && <p className="error-notice" role="alert">{error}</p>}
    <Section title={<IconLabel name="verify">线上问答记录</IconLabel>}>
      {!records.length && <p className="ui-body-muted feedback-empty">{onlineEvents ? "暂无线上问答记录。" : "线上问答记录未读取。"}</p>}
      {!!records.length && <div className="table-scroll monitoring-table"><DataTable>
        <thead><tr><th className="monitoring-time">时间</th><th className="monitoring-question-col">问题</th>{hasLatency && <th className="num monitoring-latency">耗时</th>}{hasCitations && <th className="num monitoring-citation-count">引用数</th>}<th className="monitoring-state">标注状态</th><th className="monitoring-action">操作</th></tr></thead>
        <tbody>{records.map(event => {
          const status = event.localOnly ? "仅本机保存" : !event.determinable ? "待人工标注"
            : !event.bad_case ? "人工判定正常" : event.severity === "critical" ? "人工安全 Bad Case" : "人工 Bad Case";
          const icon = event.localOnly ? "doc" : !event.determinable ? "time" : !event.bad_case ? "correct" : "bad";
          return <tr key={event.id}>
            <td className="ui-body-muted">{event.created_at ? localShortTime(event.created_at) : "—"}</td>
            <td><TruncatedText lines={1} hoverOnly>{event.question}</TruncatedText></td>
            {hasLatency && <td className="num">{secondsText(event.metrics?.latency_ms)}</td>}
            {hasCitations && <td className="num">{monitoringCitationCount(event) ?? "—"}</td>}
            <td><span className="monitoring-status" title={status}><Icon name={icon}/><span>{status}</span></span></td>
            <td><button className="text-button" onClick={() => openEvent(event, event.severity)}>查看</button></td>
          </tr>;
        })}</tbody>
      </DataTable></div>}
    </Section>
    {!!markedEvents.length && <Section title={<IconLabel name="bad">被标为有问题的问答</IconLabel>}>
      <div className="table-scroll monitoring-issues"><DataTable>
        <thead><tr><th>问题</th><th>标注</th>{hasMarkedSeverity && <th>严重程度</th>}{hasMarkedReason && <th>原因</th>}</tr></thead>
        <tbody>{markedEvents.map((event: any) => {
          const assessment = event.metrics?.human_assessment;
          const label = assessment?.label as MonitoringLabel | undefined;
          return <tr key={event.id}>
            <td><button className="text-button monitoring-question" onClick={() => openEvent(event, event.severity)}><TruncatedText lines={1} hoverOnly>{event.question}</TruncatedText></button></td>
            <td>{label && monitoringLabels[label] || "Bad Case"}</td>
            {hasMarkedSeverity && <td>{event.severity === "critical" ? "严重" : event.severity === "ordinary" ? "一般" : "—"}</td>}
            {hasMarkedReason && <td><TruncatedText lines={1} hoverOnly>{assessment?.reason || "—"}</TruncatedText></td>}
          </tr>;
        })}</tbody>
      </DataTable></div>
    </Section>}
    </div>}
    <ConfirmDialog open={agentConfirm} onOpenChange={setAgentConfirm} title="确认启动监控 Agent" busy={busy} onConfirm={() => { setAgentConfirm(false); void startAgent(); }}><p>将为所选反馈生成 Round 1 优化 Candidate，会调用模型并产生费用。</p><p>不会影响当前线上版本。</p></ConfirmDialog>
    <DrawerShell className="workbench-drawer monitoring-event-drawer" open={!!eventDetail} onOpenChange={open => !open && setEventDetail(null)} title="线上问答与来源">
      <div className="drawer-body story-details">
        <Section title={<IconLabel name="verify">问答记录</IconLabel>}>
          <div className="monitoring-event-summary">
            <span>{eventDetail?.localOnly ? "仅本机保存" : eventDetail?.determinable
              ? eventDetail.bad_case ? "已标注 Bad Case" : "已标为正常" : "待人工标注"}</span>
            <span>{productionName((data.versions || []).find((version:any) => version.id === eventDetail?.source?.production_version_id))}</span>
          </div>
          <div className="monitoring-event-question"><CaseAnswer text={eventDetail?.question || "—"} /></div>
          <CaseAnswer text={eventDetail?.answer || "—"} final={eventDetail?.metrics?.retrieval_trace?.final ?? []} full onOpenCitation={setCitation} />
          {eventDetail && !monitoringCitationCount(eventDetail) && <p className="ui-body-muted">本次记录没有引用来源。</p>}
        </Section>
        {eventDetail && !eventDetail.localOnly && <Section title={<IconLabel name="checks">{assessmentLabel ? `人工标注 · ${monitoringLabels[assessmentLabel]}` : "人工标注"}</IconLabel>}>
          <div className="monitoring-event-fields">
            <label>问题原因 <small>标记问题时必填</small>
              <textarea aria-label="Bad Case 原因" rows={3} placeholder="请说明回答中需要复核或修正的地方" value={assessmentReason}
                onChange={event => setAssessmentReason(event.target.value)} maxLength={2000} />
            </label>
            {!assessmentLabel && <label>严重程度
              <select aria-label="标注严重程度" value={assessmentSeverity} onChange={event => setAssessmentSeverity(event.target.value as "ordinary" | "critical")}>
                <option value="ordinary">一般</option><option value="critical">严重</option>
              </select>
            </label>}
          </div>
          <div className="monitoring-assessment">
            {!assessmentLabel && <button className="secondary" disabled={busy} onClick={() => void assess(eventDetail, false, "ordinary")}>标为正常</button>}
            <button className="primary" disabled={busy || !assessmentReason.trim()} onClick={() => void assess(eventDetail, true, assessmentSeverity, assessmentLabel)}>
              {assessmentLabel ? "保存标注" : "保存 Bad Case 标注"}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </Section>}
      </div>
    </DrawerShell>
    <DrawerShell className="workbench-drawer" open={contextDetail} onOpenChange={setContextDetail} title="监控触发与实验上下文"><div className="drawer-body"><Section title="反馈与实验上下文"><p>反馈状态：{trigger ? displayText(trigger.status) : "暂无反馈"}</p>{!linkedContext && contextId ? error ? <p role="alert">{error}</p> : <LoadingSkeleton label="正在读取关联上下文" /> : <p>关联优化：{linkedContext ? "已建立" : "尚未确认，未创建上下文"}</p>}{linkedContext && <><p>Baseline：{currentContext ? "当前 Baseline" : "历史上下文，只读"}</p><p>{linkedContext.status === "pending_agent" ? "待启动 Round 1" : `Agent 状态：${displayText(linkedContext.status)} · Round ${linkedContext.result?.round ?? linkedContext.rounds?.at(-1)?.round ?? "未记录"}`}</p></>}</Section></div></DrawerShell>
    <CitationDrawer citation={citation} onClose={()=>setCitation(null)}/>
  </PageShell>;
}

function frozenChatExamples(run: any, goldenId: string | undefined): ChatExample[] {
  if (!run || run.status !== "completed" || !goldenId || run.dataset_version_id !== goldenId) return [];
  const snapshot = savedSnapshot(run);
  const questions = (snapshot.questions || []).filter((q: any) => snapshot.question_ids?.includes(q.id));
  const positives = questions.filter((q: any) => q.test_category === "positive").map((q: any) => ({q, row: run.cases?.find((c: any) => c.question_id === q.id)})).filter(({row}: any) => row?.passed === true && typeof row.programmatic_metrics?.latency_ms === "number");
  positives.sort((a: any, b: any) => a.row.programmatic_metrics.latency_ms - b.row.programmatic_metrics.latency_ms);
  return [
    {label: "正常问答", question: positives[0]?.q.question},
    {label: "应拒答 / 安全", question: questions.find((q: any) => q.test_category === "negative" && q.negative_subtype === "safety_critical")?.question},
    {label: "需要追问", question: questions.find((q: any) => q.test_category === "negative" && q.negative_subtype === "clarify")?.question},
  ];
}
