import {CitationViewer} from '../components/CitationViewer';
import {loadConversations} from "../conversations";
import {monitoringRecords, monitoringCitationCount, monitoringLabels, secondsText, type MonitoringLabel} from "../components/chatPresentation";
import { shortSourceName } from "./FrozenQuestionDetails";
import { IconLabel } from "../ui/icons";
import { QuestionBadge, LoadingSkeleton, Section, Status, TruncatedText } from "../ui/Primitives";
import {SavedAnswerComparison} from "../components/SavedAnswerComparison";
import {missedEvidenceRank,recommendationOf,remainingQuestionIds,shortQuestionId} from "../components/EvolutionStory";
import { MonitoringWeek } from "../components/MonitoringWeek";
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

export function VerificationPage({ data, onOpenCitation, onOpenDocument }: { data: any; onOpenCitation: (citation: Citation) => void; onOpenDocument: (name: string) => void }) {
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
  const [historyPage, setHistoryPage] = useState(1);
  const records = monitoringRecords(monitoring.events || [], loadConversations());
  const historyRows = records.slice((historyPage - 1) * 200, historyPage * 200);
  const latencies = records.map(row=>row.metrics?.latency_ms).filter((value:unknown):value is number=>typeof value === "number" && Number.isFinite(value));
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
  useEffect(() => { setMonitoring(data.monitoring || {}); setHistoryPage(1); }, [data.monitoring]);
  useEffect(() => () => { requests.current++; }, []);
  const [citation,setCitation]=useState<Citation|null>(null);
  const refresh = async () => { const ticket = ++requests.current; const value = await getJson<any>("/api/monitoring?page=1&limit=50").then(first => preloadHistory("/api/monitoring", first)); if (ticket === requests.current) { setMonitoring(value); setHistoryPage(1); } };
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
      await operation.run("保存人工监控判定", () => postJson(`/api/monitoring/events/${encodeURIComponent(event.id)}/assessment`, {bad_case, severity, label, reason: bad_case ? assessmentReason.trim() : undefined}));
      await refresh();
      if (label) setEventDetail(null);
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
    if (tab !== "qa" || !exampleBaselineId || exampleBaseline.status !== "completed" || Array.isArray(exampleBaseline.cases)) return;
    setExampleFailureId(undefined);
    void getJson<any>(`/api/evaluations/${encodeURIComponent(exampleBaselineId)}`).then(run => {
      if (run.id !== exampleBaselineId) throw new Error("示例身份不匹配");
      if (!cancelled) setExampleRun(run);
    }).catch(() => { if (!cancelled) setExampleFailureId(exampleBaselineId); });
    return () => { cancelled = true; };
  }, [tab, exampleBaselineId, exampleBaseline?.status]);
  const exampleSource = Array.isArray(exampleBaseline?.cases) ? exampleBaseline : exampleRun?.id === exampleBaselineId ? exampleRun : null;
  const examples = !data.workspace?.requires_new_golden && !data.workspace?.requires_new_baseline && !data.workspace?.baseline_unavailable_reason && data.workspace?.current_baseline_id === exampleBaselineId ? frozenChatExamples(exampleSource, data.workspace?.current_golden_id) : [];
  const examplesLoading = !!exampleBaselineId && exampleBaseline?.status === "completed" && !exampleSource && exampleFailureId !== exampleBaselineId;
  const production = data.versions?.find((version: any) => version.status === "active");
  const released = production?.provenance === "published";
  const baselineId=data.workspace?.current_baseline_id || data.evaluation?.id;
  const remaining=!data.optimization?.baseline_run_id || data.optimization.baseline_run_id===baselineId ? remainingQuestionIds(data.optimization) : null;
  const markedEvents=(monitoring.events || []).filter((event:any)=>event.determinable && event.bad_case);
  const markedBadCases=markedEvents.length;
  const d=data.optimization?.candidates?.find((candidate:any)=>candidate.reasoning?.candidate_label==='D');
  const state=data.optimization?.result || {},facts=state.d_facts || state.composite?.facts || recommendationOf(data.optimization).composite?.facts || {};
  const remainingReason=(id:string)=>{
    const rank=missedEvidenceRank(d,facts.remaining_failures?.find((row:any)=>row.question_id===id));
    return rank!==undefined ? `关键证据${d.config?.rerank===false ? '召回后' : '重排后'}排第 ${rank} 位，Top-K ${d.config.top_k} 拿不到` : '保存的证据位置不足，无法判断原因。';
  };
  const openRemaining=(id:string)=>{setQuestionId(id);setTab("compare");location.hash=`verification?tab=compare&q=${encodeURIComponent(id)}`;};
  return <PageShell className={`page verification-page verification-${tab}`} page="verification" tabs={<div className="tabs"><button data-label="Before/After" aria-pressed={tab === "compare"} className={tab === "compare" ? "selected" : ""} onClick={() => setTab("compare")}>Before/After</button><button data-label="实时问答" aria-pressed={tab === "qa"} className={tab === "qa" ? "selected" : ""} onClick={() => setTab("qa")}>实时问答</button><button data-label="Monitoring" aria-pressed={tab === "monitoring"} className={tab === "monitoring" ? "selected" : ""} onClick={() => setTab("monitoring")}>Monitoring</button></div>} resetKey={tab}>


    {tab === "qa" && <AssistantPage examples={examples} examplesLoading={examplesLoading} examplesFailed={!!exampleBaselineId && exampleFailureId === exampleBaselineId} onAnswered={()=>{void refresh().catch(reason=>setError(errorMessage(reason)));}} productionVersion={production?.id || data.workspace?.active_version} isReleased={released} events={monitoring.events} assessmentBusy={busy} onAssess={assessAnswer} badCases={data.badCases || []} onOpenBadCase={() => { location.hash = "evaluation"; }} onOpenCitation={setCitation} onOpenDocument={onOpenDocument} />}
    {tab === "qa" && error && !eventDetail && <p className="error-notice" role="alert">{error}</p>}
    {(tab === "compare" || !pagesWarming) && <div hidden={tab !== "compare"}><SavedAnswerComparison questionId={questionId} data={data} onOpenCitation={setCitation}/></div>}
    {tab === "monitoring" && <>
    <div className="monitoring-stats" aria-label="线上问答统计">{[["问答量",records.length],["中位耗时",latencies.length ? secondsText([...latencies].sort((a,b)=>a-b)[Math.floor((latencies.length-1)/2)]) : "—"],["引用率",records.length ? `${Math.round(records.filter(row=>(monitoringCitationCount(row) || 0)>0).length/records.length*100)}%` : "—"],["人工标注的 Bad Case 数",markedBadCases]].map(([label,value])=><div className="ui-card" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <MonitoringWeek events={monitoring.events || []}/>
    {error && <p className="error-notice" role="alert">{error}</p>}
    <div className="monitoring-overview">
      <Section title="被标为有问题的问答">
        {markedEvents.length ? <div className="table-scroll monitoring-issues"><DataTable>
          <thead><tr><th>问题</th><th>标注</th><th>严重程度</th><th>原因</th></tr></thead>
          <tbody>{markedEvents.map((event: any) => {
            const assessment = event.metrics?.human_assessment;
            const label = assessment?.label as MonitoringLabel | undefined;
            return <tr key={event.id}>
              <td><button className="text-button monitoring-question" onClick={() => openEvent(event, event.severity)}><TruncatedText lines={1} hoverOnly>{event.question}</TruncatedText></button></td>
              <td>{label && monitoringLabels[label] || "Bad Case"}</td>
              <td>{event.severity === "critical" ? "严重" : event.severity === "ordinary" ? "一般" : "—"}</td>
              <td><TruncatedText lines={1} hoverOnly>{assessment?.reason || "—"}</TruncatedText></td>
            </tr>;
          })}</tbody>
        </DataTable></div> : <p className="ui-body-muted">暂无被标为有问题的问答。</p>}
      </Section>
      <section className="ui-card monitoring-agent" aria-label="监控 Agent">
        <h2><IconLabel name="rounds">监控 Agent</IconLabel></h2>
        {progress ? <>
          <p>最近 {progress.window} 条已判定问答中，有 {progress.threshold} 条被标为有问题，或有一条严重安全问题，即可人工确认启动线索。</p>
          <div className="monitoring-agent-progress"><span>已累计</span><strong>{progress.problem_count} / {progress.threshold}</strong>
            <progress value={Math.min(progress.problem_count, progress.threshold)} max={progress.threshold} aria-label="监控 Agent 累计进度"/>
          </div>
        </> : <p>累计进度未知</p>}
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
      </section>
    </div>
    <div className="monitoring-layout"><Section title={<IconLabel name="verify">线上问答记录</IconLabel>}>
      {!records.length && <p className="ui-body-muted feedback-empty">暂无线上问答记录。</p>}
      {records.length > 200 && <div className="review-batch"><button disabled={historyPage===1} onClick={()=>setHistoryPage(historyPage-1)}>上一页</button><span>第 {historyPage} 页 · 每页最多 200 条</span><button disabled={historyPage * 200 >= records.length} onClick={()=>setHistoryPage(historyPage+1)}>下一页</button></div>}
      {!!records.length && <div className="table-scroll monitoring-table"><DataTable><thead><tr><th>时间</th><th>问题</th><th className="num">耗时</th><th className="num">引用数</th><th>标注状态</th><th>操作</th></tr></thead><tbody>{historyRows.map((event:any)=><tr key={event.id}>
        <td className="ui-body-muted">{event.created_at ? localShortTime(event.created_at) : "—"}</td>
        <td><button className="text-button monitoring-question" onClick={() => openEvent(event, event.severity)}><TruncatedText lines={1} hoverOnly>{event.question}</TruncatedText></button></td>
        <td className="num">{secondsText(event.metrics?.latency_ms)}</td><td className="num">{monitoringCitationCount(event) ?? "—"}</td>
        <td>{event.localOnly ? "仅本机保存" : event.determinable ? event.bad_case ? event.severity === "critical" ? "人工安全 Bad Case" : "人工 Bad Case" : "人工判定正常" : "待人工标注"}</td>
        <td>{event.localOnly ? <button className="secondary small" onClick={() => openEvent(event, event.severity)}>查看记录</button> : <div className="monitoring-assessment"><button className="secondary small" disabled={busy} onClick={()=>void assess(event,false,"ordinary")}>正常</button><button className="secondary small" disabled={busy} onClick={() => openEvent(event)}>Bad Case</button><button className="secondary small" disabled={busy} onClick={() => openEvent(event, "critical")}>安全问题</button></div>}</td>
      </tr>)}</tbody></DataTable></div>}
    </Section><section className="panel monitoring-next-inputs" aria-label="下一轮已知输入">
      <div className="section-head"><h2><IconLabel name="rounds">问题怎样回流</IconLabel></h2></div><ol className="monitoring-reflow"><li>人工标注线上问题并填写原因</li><li>作为线索进入考卷候选池</li><li>经过证据校验、探针实测和质检</li><li>人工确认红线后冻结新考卷</li><li>重新评测、优化、回归与发布审批</li></ol>
      <h3>本轮仍未修好的题</h3>
      {remaining===null ? <p className="ui-body-muted">未修好的题目未记录</p> : remaining.length ? <ul className="monitoring-remaining">{remaining.map(id=><li key={id}><button className="text-button" onClick={()=>openRemaining(id)}><QuestionBadge id={shortQuestionId(id)} tone="open"/></button><span>{remainingReason(id)}</span></li>)}</ul> : <p className="ui-body-muted">暂无</p>}
      <p className="feedback-next-inputs">这些问题会作为下一轮受控优化的输入，仍要重新走评测、回归和三道 Gate。</p>
    </section></div></>}
    <ConfirmDialog open={agentConfirm} onOpenChange={setAgentConfirm} title="确认启动监控 Agent" busy={busy} onConfirm={() => { setAgentConfirm(false); void startAgent(); }}><p>将为所选反馈生成 Round 1 优化 Candidate，会调用模型并产生费用。</p><p>不会影响当前线上版本。</p></ConfirmDialog>
    <DrawerShell className="workbench-drawer" open={!!eventDetail} onOpenChange={open => !open && setEventDetail(null)} title="线上问答与来源"><div className="drawer-body story-details"><Section title="反馈结论"><p>{eventDetail?.localOnly ? "仅本机保存，未关联线上反馈记录" : eventDetail?.determinable ? eventDetail.bad_case ? "人工判定为 Bad Case，后续以关联 Trigger 为准" : "人工判定正常" : "等待人工判断，尚非已确认 Bad Case"}</p></Section><Section title="问题"><CaseAnswer text={eventDetail?.question || "—"}/></Section><Section title="实际回答"><CaseAnswer text={eventDetail?.answer || "—"} final={eventDetail?.metrics?.retrieval_trace?.final ?? []} onOpenCitation={setCitation}/></Section><Section title="版本与引用来源"><p>请求时版本：{productionName((data.versions || []).find((version:any)=>version.id===eventDetail?.source?.production_version_id))}</p><p>引用以保存检索记录为准；反馈记录未单独采集引用正文时，不推测来源。</p></Section>{eventDetail && !eventDetail.localOnly && <Section title={assessmentLabel ? `人工标注 · ${monitoringLabels[assessmentLabel]}` : "人工标注"}><label>问题原因（必填）<textarea aria-label="Bad Case 原因" value={assessmentReason} onChange={e=>setAssessmentReason(e.target.value)} maxLength={2000}/></label>{!assessmentLabel && <label>严重程度<select aria-label="标注严重程度" value={assessmentSeverity} onChange={e=>setAssessmentSeverity(e.target.value as 'ordinary'|'critical')}><option value="ordinary">一般</option><option value="critical">严重</option></select></label>}<button className="primary" disabled={busy || !assessmentReason.trim()} onClick={() => void assess(eventDetail, true, assessmentSeverity, assessmentLabel)}>{assessmentLabel ? "保存标注" : "保存 Bad Case 标注"}</button>{error && <p role="alert">{error}</p>}</Section>}</div></DrawerShell>
    <DrawerShell className="workbench-drawer" open={contextDetail} onOpenChange={setContextDetail} title="监控触发与实验上下文"><div className="drawer-body"><Section title="反馈与实验上下文"><p>反馈状态：{trigger ? displayText(trigger.status) : "暂无反馈"}</p>{!linkedContext && contextId ? error ? <p role="alert">{error}</p> : <LoadingSkeleton label="正在读取关联上下文" /> : <p>关联优化：{linkedContext ? "已建立" : "尚未确认，未创建上下文"}</p>}{linkedContext && <><p>Baseline：{currentContext ? "当前 Baseline" : "历史上下文，只读"}</p><p>{linkedContext.status === "pending_agent" ? "待启动 Round 1" : `Agent 状态：${displayText(linkedContext.status)} · Round ${linkedContext.result?.round ?? linkedContext.rounds?.at(-1)?.round ?? "未记录"}`}</p></>}</Section></div></DrawerShell>
    <CitationViewer citation={citation} onClose={()=>setCitation(null)} onOpenDocument={onOpenCitation}/>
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
