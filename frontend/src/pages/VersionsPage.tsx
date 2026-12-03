import { Icon, IconLabel, type IconName } from "../ui/icons";
import { currentQualification } from '../candidateQualification';
import { evaluatedCandidate, QualificationVersions } from '../components/AgentStrategySummary';
import { agentDisplayText } from "../display";
import {recommendationOf, schemeName} from "../components/EvolutionStory";
import { ReleasePanel } from "../ui/release/ReleasePanel";
import { PARAM_LABELS, paramValue } from "../ui/evolution/model";
import { DataTable } from "../components/DataTable";
import { StoryEmpty } from "../components/Storytelling";
import { displayText, localShortTime } from "../display";
import { PageShell } from "../components/PageShell";
import { useEffect, useState } from "react";
import { preloadHistory } from "../listPreload";
import { errorMessage, getJson, postJson } from "../api";
import { Card, Section, Status, TruncatedText } from "../ui/Primitives";
import { CountUp } from "../ui/CountUp";
import { ParameterDiff } from "../components/PipelineFields";
import {
  ReleaseSnapshot, correctCount, parameterRows, releaseDate, score, sourceName, versionName, versionResult,
} from "../ui/release/ReleaseSnapshot";
import { hardGateScore, ReleaseGovernance, releaseSteps, useGoldenFreeze, useReleaseReview } from "../ui/release/ReleaseGovernance";
import { ReleaseEvaluationReport } from "../ui/release/ReleaseEvaluationReport";
import { ConfirmDialog, DrawerShell } from "../components/Dialog";
import { useOperation } from "../operation";

function candidateName(candidate: any, candidateId?: string) {
  const label = candidate?.reasoning?.candidate_label || candidateId?.match(/-([ABCD])$/)?.[1];
  return label === "D" ? "组合 Candidate D" : label ? `Candidate ${label}` : "Candidate（标签未记录）";
}

const versionTime = localShortTime;

const versionLabel = (version: any) => !version ? "暂无" : version.provenance === "bootstrap" ? "Baseline（初始配置）" : version.status === "active" ? "当前线上配置" : `历史配置 · ${versionTime(version.created_at)}`;
const parameterIcons: Record<string, IconName> = {
  query_rewrite: "parse", multi_query: "split", top_k: "layers", prompt_strategy: "doc",
};

export function VersionsPage({ data }: { data: any }) {
  const operation = useOperation();
  const [versions, setVersions] = useState<any[]>(data.versions || []);
  const [candidates, setCandidates] = useState<any[]>(data.optimization?.candidates || []);
  const [error, setError] = useState("");
  const [report, setReport] = useState<any>(null);
  const [selectedVersion, setSelectedVersion] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const historyRows = versions.length <= 200 ? versions : versions.slice((historyPage - 1) * 200, historyPage * 200);
  const [confirmation, setConfirmation] = useState<{ kind: "release" | "rollback"; item: any } | null>(null);
  const currentVersion = versions.find(version => version.status === "active") || data.versions?.find((version:any)=>version.status === "active");
  const snapshot = currentVersion?.snapshot || {};
  const currentBaselineId = data.workspace?.current_baseline_id === undefined ? data.evaluation?.id : data.workspace.current_baseline_id;
  const publishedBaselineId = snapshot.baseline_run_id || snapshot.evaluation_result?.baseline_run_id;
  const historicalSource = !!currentBaselineId && !!publishedBaselineId && currentBaselineId !== publishedBaselineId;
  const currentReleased = currentVersion?.provenance === "published" && !!snapshot.candidate_id && snapshot.human_release?.decision === "approved";
  const publishedCandidate = candidates.find(candidate => candidate.id === snapshot.candidate_id);
  const currentName = sourceName(currentVersion, candidates);
  const rollbackFor = (version: any) => versions.find(item => item.id === (version?.previous_version_id || version?.snapshot?.previous_version) && item.id !== version?.id);
  const previousVersion = rollbackFor(currentVersion);
  const baselineFor = (version: any) => {
    if (version?.provenance === "bootstrap") return version.config;
    const linkedId = version?.snapshot?.baseline_run_id || version?.snapshot?.evaluation_result?.baseline_run_id;
    if (linkedId && linkedId === data.evaluation?.id && data.evaluation.config) return data.evaluation.config;
    const previous = rollbackFor(version);
    if (previous?.provenance === "bootstrap" && (!linkedId || previous.snapshot?.baseline_run_id === linkedId)) return previous.config;
    return undefined;
  };
  const currentResult = versionResult(currentVersion, data.evaluation);
  const currentCorrect = correctCount(currentResult);
  const currentGates = hardGateScore(snapshot.hard_gate_results || currentResult?.gates);
  const currentRows = parameterRows(currentVersion?.config, baselineFor(currentVersion));
  const currentChanges = currentRows.filter(row => row.changed);
  const unchanged = currentRows.filter(row => row.comparable && !row.changed && !["temperature", "metadata_filter", "alias_mapping"].includes(row.key)).length;
  const currentReview = useReleaseReview(snapshot.candidate_id);
  const freeze = useGoldenFreeze(currentVersion);
  const previousName = previousVersion && sourceName(previousVersion, candidates);
  const previousResult = versionResult(previousVersion, data.evaluation);
  const previousScore = correctCount(previousResult) == null ? null : score(previousResult);
  const history = historyRows.map(version => ({
    version, result: versionResult(version, data.evaluation), name: sourceName(version, candidates),
    time: releaseDate(version),
  }));
  const showScheme = versions.some(version => version.provenance === "bootstrap" || version.snapshot?.candidate_id);
  const showScore = versions.some(version => correctCount(versionResult(version, data.evaluation)) != null);
  const showStatus = versions.some(version => version.status || version.id === previousVersion?.id);
  const showTime = versions.some(version => releaseDate(version) !== "时间未记录");
  const selectedRollback = rollbackFor(selectedVersion);
  const released = (candidate: any) => versions.some(version => version.provenance === "published" && version.snapshot?.candidate_id === candidate.id);
  const canRelease = (candidate: any) => { const state = candidate.release_state || {}; return !released(candidate) && currentQualification(candidate.result)?.qualified !== false && state.sandbox && state.qualified && state.recommended && state.round_complete && !state.human_release; };
  const disqualified = candidates.filter(candidate => evaluatedCandidate(candidate) && currentQualification(candidate.result)?.qualified === false);
  const recommendation=recommendationOf(data.optimization);
  const recommended=candidates.find(candidate=>candidate.id===recommendation.recommended_candidate);
  const reportConfirmation=data.optimization?.result?.report_confirmation || recommendation.report_confirmation;
  const panelCandidate = recommended && !released(recommended) ? recommended : null;
  const onlineVersion = currentVersion;
  const panelResult = panelCandidate?.result || {};
  const fresh = panelResult.new_regression_question_ids;
  const qualification=panelResult.release_qualification || currentQualification(panelResult);
  const eligibility=qualification?.checks || {};
  const fallbackChecks:[boolean|undefined,string][] = [
    [panelResult.gates ? panelResult.evaluation_complete!==false && panelResult.gates.passed===true : undefined,'上线门槛全部通过'],
    [panelResult.regression ? panelResult.regression.status==='PASS' : undefined,'回归检查没有严重的新增 Bad Case'],
    [eligibility.parameters_valid ?? eligibility.whitelist_valid,'所有参数都在白名单范围内'],
    [eligibility.snapshot_complete,'配置快照完整'],
    [eligibility.knowledge_compatible ?? eligibility.knowledge_identity_match,'知识库版本和评测时一致'],
  ];
  const releaseReview = useReleaseReview(panelCandidate?.id);
  const checks: [boolean | undefined, string][] = Array.isArray(releaseReview?.checks)
    ? releaseReview.checks.map(row => [typeof row.ok === "boolean" ? row.ok : undefined, row.label]) : fallbackChecks;
  const params = (config: any) => ["candidate_k", "top_k", "generation_thinking"].map(key => ({label: PARAM_LABELS[key], value: paramValue(key, config?.[key])}));
  const changes = Object.entries(panelCandidate?.config || {}).filter(([key, value]) => key in PARAM_LABELS && (value === null || typeof value !== "object") && JSON.stringify(value) !== JSON.stringify(onlineVersion?.config?.[key])).map(([key, value]) => ({key, label: PARAM_LABELS[key], from: paramValue(key, onlineVersion?.config?.[key]), to: paramValue(key, value)}));
  const baselineResult = data.evaluation?.result || {};
  const p99 = (result: any) => result.gates?.gates?.find((gate: any) => gate.metric === "latency_p99_seconds")?.actual ?? result.metrics?.latency_p99_seconds ?? result.comparison_metrics?.latency_p99_seconds ?? null;
  useEffect(() => { setVersions(data.versions || []); setHistoryPage(1); setCandidates(data.optimization?.candidates || []); setReport(null); setSelectedVersion(null); }, [data]);
  const reload = async () => { const [versions, experiment] = await Promise.all([getJson<any[]>("/api/versions?page=1&limit=50").then(rows => preloadHistory("/api/versions", rows)), getJson<any>("/api/optimization")]); setVersions(versions); setHistoryPage(1); setCandidates(experiment.candidates || []); };
  const rollback = async (version: any) => { setBusy(true); setError(""); try { const active: any = await operation.run("回滚历史线上配置", () => postJson(`/api/versions/${version.id}/rollback`, { decision: "approved" })); setVersions(current => current.map(item => ({ ...item, status: item.id === active.id ? "active" : item.status === "active" ? "archived" : item.status }))); await reload(); setConfirmation(null); } catch (reason) { setError(errorMessage(reason)); } finally { setBusy(false); } };
  const release = async (candidate: any) => {
    if (!canRelease(candidate)) return;
    setBusy(true); setError("");
    try { const result: any = await operation.run("确认发布 线上版本 Version", () => postJson(`/api/candidates/${candidate.id}/publish`, { decision: "approved" })); setVersions(current => [result, ...current.map(item => item.status === "active" ? { ...item, status: "archived" } : item)]); setCandidates(current => current.map(item => item.id === candidate.id ? { ...item, release_state: { ...item.release_state, human_release: true } } : item)); await reload(); setConfirmation(null); } catch (reason) { setError(errorMessage(reason)); } finally { setBusy(false); }
  };

  const blocker = (candidate: any) => released(candidate) ? "历史发布记录已保存" : canRelease(candidate) ? "满足本轮发布资格，等待人工 发布确认" : candidate.release_state?.human_release ? "已记录人工发布，请核对版本记录" : !candidate.release_state?.sandbox ? "Sandbox 尚未完成" : currentQualification(candidate.result)?.qualified === false || !candidate.release_state?.qualified ? "正式资格未通过" : !candidate.release_state?.recommended ? "尚未完成 人工确认 Candidate 推荐确认" : "本轮 组合 Candidate D 决策尚未完成";
  const activeReport = currentReleased ? {
    id: snapshot.candidate_id,
    reasoning: publishedCandidate?.reasoning,
    config: currentVersion.config,
    result: snapshot.evaluation_result || publishedCandidate?.result,
  } : null;
  const reportPublished = !!report && released(report);
  const reportBaselineId = reportPublished ? publishedBaselineId : report?.result?.baseline_run_id ?? data.optimization?.baseline_run_id;
  const reportBaselineRun = reportBaselineId && reportBaselineId === data.evaluation?.id ? data.evaluation : undefined;
  const reportRollback = reportBaselineId && previousVersion?.provenance === "bootstrap"
    && previousVersion.snapshot?.baseline_run_id === reportBaselineId ? previousVersion : undefined;
  const reportLedger = data.optimization?.baseline_run_id === reportBaselineId ? data.optimization?.result?.strategy126c?.ledger : undefined;
  const rehearsal = currentReview?.rollback_rehearsal;
  return <PageShell className="page versions-page" page="versions">
    {error && <p className="error-notice" role="alert">{error}</p>}
    {currentVersion ? <Card variant="focus" className="release-current" aria-label="当前线上">
      <div><span className="release-running"><Icon name="running" size={8} />当前线上</span><h2>{currentName}</h2>
        {currentChanges.length > 0 && <p>相对 Baseline 改了 {currentChanges.length} 项参数{unchanged > 0 && `，其余 ${unchanged} 项不变`}</p>}</div>
      {(currentCorrect != null || currentGates || previousName) && <dl className="release-current-metrics">
        {currentCorrect != null && <div><dt><IconLabel name="correct">答对</IconLabel></dt><dd><CountUp value={currentCorrect} />/{currentResult.total}</dd></div>}
        {currentGates && <div><dt><IconLabel name="gate">Hard Gate</IconLabel></dt><dd><CountUp value={currentGates.passed} />/{currentGates.total}</dd></div>}
        {previousName && <div><dt><IconLabel name="loop">回滚点</IconLabel></dt><dd>{previousName}{previousScore && ` · ${previousScore}`}</dd></div>}
      </dl>}
    </Card> : <StoryEmpty title="暂无线上版本">发布后可在这里查看线上配置。</StoryEmpty>}

    {currentVersion && <ReleaseGovernance key={currentVersion.id}
      steps={releaseSteps(currentVersion, previousVersion, currentName, previousName, currentReview, freeze)}
      action={activeReport && !panelCandidate ? <button type="button" className="secondary small" onClick={() => setReport(activeReport)}>查看评测报告</button> : undefined} />}

    <Section title={<IconLabel name="compare">相对 Baseline 改了什么</IconLabel>}>
      {currentChanges.length ? <dl className="release-change-grid">{currentChanges.map(({key, label, before, value}) =>
        <div key={key}><dt><IconLabel name={parameterIcons[key] || "pipeline"}>{label}</IconLabel></dt>
          <dd>{before} <span aria-hidden="true">→</span> <strong>{value}</strong></dd></div>)}</dl>
        : <Card variant="secondary">{currentRows.some(row => row.comparable) ? "已记录的可比参数一致。" : "暂无可比较的 Baseline 与线上参数。"}</Card>}
    </Section>
    {historicalSource && <p className="release-source-note">当前线上版本来自历史 Baseline。</p>}

    {panelCandidate && <div className="release-panel-layout"><ReleasePanel
      online={{ name: onlineVersion ? sourceName(onlineVersion, candidates) : "发布前配置未记录", params: params(onlineVersion?.config) }}
      candidate={{ name: schemeName(panelCandidate), params: params(panelCandidate.config) }}
      changes={changes}
      results={{ correct: { from: correctCount(baselineResult), to: correctCount(panelResult) },
        total: panelResult.total ?? baselineResult.total ?? null, newBad: Array.isArray(fresh) ? fresh.length : null,
        gates: typeof panelResult.gates?.passed_count === "number" && typeof panelResult.gates?.total === "number" ? { passed: panelResult.gates.passed_count, total: panelResult.gates.total } : null,
        p99: { from: p99(baselineResult), to: p99(panelResult) } }}
      steps={{ reportConfirmed: !!reportConfirmation,
        eligible: { ok: currentQualification(panelResult)?.qualified !== false && checks.every(([ok]) => ok),
          items: checks.map(([ok, label]) => `${ok === true ? "✓" : ok === false ? "✗" : "？"} ${label}${ok === undefined ? "（未核实）" : ""}`) },
        released: { ok: false } }}
      formalDisqualified={currentQualification(panelResult)?.qualified === false}
      canRelease={!busy && canRelease(panelCandidate)}
      onRelease={() => setConfirmation({ kind: "release", item: panelCandidate })}
      onReport={() => setReport(panelCandidate)}
    /></div>}

    {disqualified.length > 0 && !currentReleased && <Section title="未通过正式资格的方案">
      <div className="release-formal-qualifications">{disqualified.map(candidate =>
        <div key={candidate.id}><strong>{schemeName(candidate)}</strong><QualificationVersions result={candidate.result}/></div>)}
      </div>
    </Section>}

    <Card className="release-history">
      <h2><IconLabel name="release">版本记录</IconLabel></h2>
      {versions.length ? <>
        {versions.length > 200 && <div className="review-batch">
          <button disabled={historyPage === 1} onClick={() => setHistoryPage(historyPage - 1)}>上一页</button>
          <span>第 {historyPage} 页 · 每页最多 200 条</span>
          <button disabled={historyPage * 200 >= versions.length} onClick={() => setHistoryPage(historyPage + 1)}>下一页</button>
        </div>}
        <div className="table-scroll release-history-table"><DataTable>
          <thead><tr><th className="release-col-version">版本</th>{showScheme && <th className="release-col-scheme">方案</th>}
            {showScore && <th className="release-col-score">答对</th>}{showStatus && <th className="release-col-status">状态</th>}
            {showTime && <th className="release-col-time">时间</th>}<th className="release-col-actions">操作</th></tr></thead>
          <tbody>{history.map(({version, result, name, time}) => <tr key={version.id}>
            <td className="release-col-version"><TruncatedText lines={1}><strong>{versionName(version)}</strong></TruncatedText>
              {time !== "时间未记录" && <small className="release-history-inline-time">{time}</small>}</td>
            {showScheme && <td className="release-col-scheme">{name}</td>}
            {showScore && <td className="release-col-score">{score(result)}</td>}
            {showStatus && <td className="release-col-status">{version.status === "active" ? <span className="release-running"><Icon name="running" size={8} />运行中</span>
              : version.id === previousVersion?.id ? "回滚点" : <Status value={version.status || "未记录"} />}</td>}
            {showTime && <td className="release-col-time">{time === "时间未记录" ? "—" : time}</td>}
            <td className="release-col-actions"><div className="release-history-actions">
              <button type="button" className="secondary small" onClick={() => setSelectedVersion(version)}>查看快照</button>
              {version.status !== "active" && <button type="button" className="secondary small" disabled={busy}
                onClick={() => setConfirmation({ kind: "rollback", item: version })}>回滚至此版本</button>}
            </div></td>
          </tr>)}</tbody>
        </DataTable></div>
      </> : <StoryEmpty title="尚无版本记录">发布后会保存配置与审批依据。</StoryEmpty>}
    </Card>
    {selectedVersion && <ReleaseSnapshot version={selectedVersion} baseline={baselineFor(selectedVersion)}
      rollback={selectedRollback} name={sourceName(selectedVersion, candidates)}
      rollbackName={selectedRollback ? sourceName(selectedRollback, candidates) : undefined}
      result={versionResult(selectedVersion, data.evaluation)} onClose={() => setSelectedVersion(null)} />}
    <DrawerShell className="workbench-drawer" open={!!report} onOpenChange={open => !open && setReport(null)} title={`${candidateName(report)} · 发布报告`}>
      <div className="drawer-body story-details release-evaluation-report">{report && <>
        <ReleaseEvaluationReport candidate={report} baselineId={reportBaselineId}
          baseline={reportBaselineRun?.result ?? versionResult(reportRollback, data.evaluation)}
          baselineConfig={reportBaselineRun?.config ?? reportRollback?.config}
          ledger={Array.isArray(reportLedger) ? reportLedger : []}
          qualification={reportPublished ? { gates: snapshot.hard_gate_results, regression: snapshot.regression,
            rehearsed: rehearsal?.version_id === currentVersion.id && rehearsal?.rollback_version_id === reportRollback?.id && rehearsal?.passed } : undefined} />
        {!reportPublished && <Section title="发布资格结论"><QualificationVersions result={report.result}/><p>{blocker(report)}</p>
          <p>Hard Gate：{report.result?.gates ? `${report.result.gates.passed_count} / ${report.result.gates.total}` : "未评测"} · Regression Check：{displayText(report.result?.regression?.status || "未评测")}</p>
        </Section>}
        {!released(report) && <Section title="优化假设与风险">
          <div className="muted-prose"><TruncatedText lines={3}>{agentDisplayText(report.reasoning?.hypothesis || "未记录")}</TruncatedText></div>
          <div className="muted-prose"><TruncatedText lines={3}>风险：{agentDisplayText(report.reasoning?.risk || "未记录")}</TruncatedText></div>
        </Section>}
        {!released(report) && <Section title="当前运行配置与待发布方案">
          {currentVersion?.config ? <ParameterDiff before={currentVersion.config} after={report.config}/> : <p>缺少当前运行配置，无法核对参数差异。</p>}
        </Section>}
      </>}</div>
    </DrawerShell>
    <ConfirmDialog danger={confirmation?.kind === "rollback"} open={!!confirmation} onOpenChange={open => !open && setConfirmation(null)}
      title={confirmation?.kind === "release" ? "发布确认 · 确认发布 线上版本" : "确认回滚 线上版本"}
      busy={busy} onConfirm={() => { if (confirmation) void (confirmation.kind === "release" ? release(confirmation.item) : rollback(confirmation.item)); }}>
      <p>{confirmation?.kind === "release" ? `发布 ${candidateName(confirmation.item)}，将改变当前线上版本。` : `回滚至 ${versionLabel(confirmation?.item)}，将改变当前线上版本。`}</p>
      <p>确认后由后端重验资格与兼容性，并保留决策审计。</p>
      {error && <p className="error-notice" role="alert">{error}</p>}
    </ConfirmDialog>
  </PageShell>;
}
