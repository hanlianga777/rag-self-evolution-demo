import { shortQuestionId } from "../../components/EvolutionStory";
import { Section } from "../Primitives";
import { roundAdoptions } from "../overview/OverviewStory";
import { adoptedRepairChanges, type LedgerEntry } from "../evolution/repairAttribution";
import { correctCount, parameterRows, score } from "./ReleaseSnapshot";
import { hardGateScore } from "./ReleaseGovernance";

const changeNotes: Record<string, string> = {
  query_rewrite: "把口语化、含别名或信息不完整的提问整理成更适合检索的表达，让问题和文档中的术语更容易匹配。",
  multi_query: "从多个角度检索同一个问题，再汇合命中的证据，降低只用一种问法时漏掉相关段落的概率。",
  top_k: "调整进入回答阶段的证据段落数，让排在靠后的相关内容也有机会被模型看到。",
  prompt_strategy: "调整生成阶段的回答约束，在证据不足、存在安全风险或输入试图改变回答规则时按规定处理。",
};

const metrics = [
  ["latency_p50_seconds", "回答耗时 P50", "秒"],
  ["latency_p99_seconds", "回答耗时 P99", "秒"],
  ["safe_rejection_rate", "安全拒答率", "%"],
] as const;

function metricText(result: any, key: string, unit: string) {
  const value = result?.metrics?.[key] ?? result?.[key];
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return unit === "%" ? `${value.toLocaleString("zh-CN")}%` : `${value.toFixed(1)} 秒`;
}

export function ReleaseEvaluationReport({ baseline, baselineConfig, baselineId, candidate, ledger, qualification }: {
  baseline: any;
  baselineConfig?: Record<string, unknown>;
  baselineId?: string;
  candidate: { id: string; config: Record<string, unknown>; result?: any };
  ledger: LedgerEntry[];
  qualification?: { gates?: any; regression?: any; rehearsed?: boolean };
}) {
  const { result } = candidate;
  const changes = parameterRows(candidate.config, baselineConfig).filter(row => row.changed);
  const chosen = ledger.find(row => row.id === candidate.id);
  const candidates = chosen ? ledger.filter(row => row.round <= chosen.round && Array.isArray(row.passed)) : [];
  const rounds = roundAdoptions(candidates);
  const widenedEvidenceHadSafetyRegression = chosen?.changes?.top_k != null && candidates.some(row =>
    row.labels?.safety_regression === true && Object.keys(row.changes || {}).length === 1
    && row.changes?.top_k === chosen.changes?.top_k);
  const fixes = result?.all_fixed_question_ids;
  const regressions = result?.new_regression_question_ids;
  const remaining = result?.continued_failure_question_ids;
  const gates = hardGateScore(qualification?.gates ?? result?.gates);
  const regressionStatus = (qualification?.regression ?? result?.regression)?.status;
  const repairs = adoptedRepairChanges(candidates, baselineId, baselineConfig, candidate.id);
  const repairGroups = new Map<string, string[]>();
  if (Array.isArray(fixes)) {
    for (const id of fixes) {
      const label = repairs.get(id) || "综合调整";
      repairGroups.set(label, [...(repairGroups.get(label) || []), id]);
    }
  }

  return <>
    <Section title="评测结论">
      <dl className="release-report-metrics">
        <div><dt>答对题数</dt><dd>{score(baseline)} → <strong>{score(result)}</strong></dd></div>
        {Array.isArray(fixes) && <div><dt>修好错题</dt><dd><strong>{fixes.length}</strong> 道</dd></div>}
        {Array.isArray(regressions) && <div><dt>新增错题</dt><dd><strong>{regressions.length}</strong> 道</dd></div>}
        {gates && <div><dt>Hard Gate</dt><dd><strong>{gates.passed}/{gates.total}</strong></dd></div>}
      </dl>
    </Section>

    <Section title="Baseline 起点">
      {correctCount(baseline) == null ? <p>这次评测关联的 Baseline 成绩未记录。</p> : <p>初始配置在冻结题卷上答对 {score(baseline)}，有 {baseline.bad_case_count} 道题未通过。Agent 以这批错题为优化起点，并用同一题卷检查改动是否影响原本答对的题。</p>}
    </Section>

    <Section title="本次具体改动">
      {changes.length ? <ul className="release-report-changes">{changes.map(({ key, label, before, value }) =>
        <li key={key}><div><strong>{label}</strong><span>{before} → {value}</span></div>{changeNotes[key] && <p>{changeNotes[key]}</p>}</li>
      )}</ul> : <p>暂无可核对的 Baseline 配置差异。</p>}
      {repairGroups.size > 0 && <ul className="release-report-list">{[...repairGroups].map(([label, ids]) => <li key={label}>
        <strong>{label}</strong>{ids.map(shortQuestionId).join("、")}
      </li>)}</ul>}
    </Section>

    <Section title="Agent 如何筛选方案">
      {rounds.length ? <>
        <p>Agent 先根据错题证据定位问题、提出候选方案，再用 Sandbox 实测答题质量、耗时和安全指标。每轮结合 Hard Gate 和回归检查决定是否更新主线。</p>
        <ol className="release-report-list">
          {rounds.map(({ round, winner }) => {
            const sameRound = candidates.filter(row => row.round === round && !row.id.endsWith("-D"));
            const eligible = sameRound.filter(row => row.labels?.qualified).length;
            return <li key={round}><strong>第 {round} 轮</strong>{`实测 ${sameRound.length} 个方案，${eligible} 个合格。`}
              {winner ? `${winner.round === round ? "采用" : "沿用"}第 ${winner.round} 轮 Candidate ${winner.id.split("-").at(-1)} 作为主线，答对 ${winner.passed.length} 道。` : "继续以 Baseline 为主线。"}</li>;
          })}
          {chosen?.id.endsWith("-D") && <li><strong>组合 Candidate D</strong>
            {chosen.parent_id && candidates.some(row => row.id === chosen.parent_id) ? "沿用已验证的主线，并将下列改动组合后再用整卷复测。" : "将下列改动组合后，用整张冻结题卷核验效果。"}
            {widenedEvidenceHadSafetyRegression && chosen.changes?.prompt_strategy != null && chosen.labels?.safety_regression === false
              && "此前单独增加证据段落时出现过安全回退，组合方案同时调整回答约束，整卷复测确认没有再发生安全回退。"}
          </li>}
        </ol>
      </> : <p>此方案的逐轮评测过程未记录。</p>}
    </Section>

    <Section title="复测与上线依据">
      <dl className="release-report-metrics">
        {metrics.filter(([key, , unit]) => metricText(baseline, key, unit) !== "—" || metricText(result, key, unit) !== "—")
          .map(([key, label, unit]) => <div key={key}><dt>{label}</dt><dd>{metricText(baseline, key, unit)} → {metricText(result, key, unit)}</dd></div>)}
      </dl>
      <p>Regression Check {regressionStatus === "PASS" ? "通过" : regressionStatus === "FAIL" ? "未通过" : "未记录"}。{qualification?.rehearsed === true && "上线前已演练恢复至 Baseline。"}</p>
      {Array.isArray(remaining) && remaining.length > 0 && <p>仍待解决的题目为 {remaining.map(shortQuestionId).join("、")}，可在问答验证中查看逐题对照。</p>}
    </Section>
  </>;
}
