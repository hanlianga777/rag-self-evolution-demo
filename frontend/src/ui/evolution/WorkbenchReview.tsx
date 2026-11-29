import { storyText } from "../../components/EvolutionStory";
import { gateNames, pipelineValue } from "../../display";
import { HoverCard } from "../HoverCard";
import { cardIcon, Icon, IconLabel } from "../icons";
import { Card } from "../Primitives";
import { gateGroups, gateValueText } from "./WorkbenchGates";
import { shortId } from "./model";
import { adoptedRepairChanges } from "./repairAttribution";
import {
  changeTags, dComposition, deltaComplete, idsText, regressionCounts, remainingAnalysis, scoreText, shortName,
  type Run, type WorkbenchData,
} from "./workbenchData";

const verdicts = { retained: "保持答对", fixed: "修好", broken: "弄坏", remaining: "仍答错" };
const directions = [
  { key: "query_rewrite", keys: ["query_rewrite", "multi_query"], label: "改写查询" },
  { key: "top_k", keys: ["top_k"], label: "扩大交付" },
  { key: "rerank", keys: ["rerank"], label: "换排序方式" },
  { key: "candidate_k", keys: ["candidate_k"], label: "扩候选池" },
  { key: "hybrid_alpha", keys: ["hybrid_alpha"], label: "调混合权重" },
  { key: "prompt_strategy", keys: ["prompt_strategy"], label: "回答提示" },
];

function runDelta(data: WorkbenchData, run: Run) {
  return run.fromParent ?? (run.parentId === data.baseline.id ? run.comparison : undefined);
}

function exploration(data: WorkbenchData, chosen?: Run) {
  const { baseline, runs, d, dParent, dSources, tuningKey } = data;
  const combinedTopK = dSources.some(({ key }) => key === "top_k") && tuningKey === "prompt_strategy";
  const repairs = adoptedRepairChanges(data.ledger, baseline.id, baseline.config, chosen?.id);
  return directions.flatMap(({ key, keys, label }) => {
    const trials = runs.filter(run => run.complete && keys.some(parameter => Object.hasOwn(run.changes ?? {}, parameter))
      && !(key === "prompt_strategy" && run === d && combinedTopK));
    if (!trials.length) return [];
    const deltas = trials.map(run => runDelta(data, run)).filter(deltaComplete);
    const success = trials.find(run => {
      const delta = runDelta(data, run);
      return run.qualified === true && deltaComplete(delta) && delta.fixed.length > 0 && !delta.broken.length;
    });
    const mostBroken = Math.max(0, ...deltas.map(delta => delta.broken.length));
    const mixed = deltas.some(delta => delta.fixed.length > delta.broken.length && delta.broken.length > 0);
    const outcome = success ? "有效" : mixed ? "有副作用" : deltas.length ? "无效" : undefined;
    const trial = success ?? trials[0];
    const changes = Object.fromEntries(Object.entries(trial.changes ?? {}).filter(([parameter]) => keys.includes(parameter)));
    const tags = key === "query_rewrite" && changes.query_rewrite === true && Number(changes.multi_query) > 1
      ? ["Query Rewrite + Multi-Query"] : changeTags(changes, data.byId.get(trial.parentId ?? "")?.config ?? baseline.config);
    const prompt = key === "top_k" && trial === d && combinedTopK ? pipelineValue(d?.changes?.prompt_strategy, "prompt_strategy") : undefined;
    if (prompt) tags.push(`Prompt ${prompt}`);
    const delta = success && runDelta(data, success);
    const repaired = delta?.fixed?.filter(id => repairs.get(id)?.includes(key === "top_k" ? "Top-K" : tags[0]));
    const recovered = prompt ? dComposition(data)?.recovered : undefined;
    const repairNote = deltaComplete(delta) ? `修好 ${delta.fixed.length} 题${repaired?.length ? `（${idsText(repaired)}）` : ""}` : undefined;
    const summary = success && repairNote
      ? recovered?.length
        ? `单调 Top-K 使 ${idsText(recovered)} 回退，组合后恢复，另${repairNote}`
        : `${shortName(success)}${success === d && dParent ? ` 比 ${shortName(dParent)} 多` : " "}${repairNote}`
      : mostBroken
        ? `${changes.rerank === "query_only" ? "只看原问题，" : ""}${mixed ? "有修复，也" : ""}弄坏 ${mostBroken} 题${changes.rerank === "query_only" ? "，放弃" : ""}`
        : deltas.length ? "相对底座没有新增修复" : undefined;
    return [{ key, label, tags, trials, outcome, summary }];
  });
}

function CaseEvidence({ data, run, counts }: {
  data: WorkbenchData; run: Run; counts: NonNullable<ReturnType<typeof regressionCounts>>;
}) {
  const fixed = new Set(run.comparison?.fixed);
  const broken = new Set(run.comparison?.broken);
  const remaining = new Set(run.remainingIds);
  const questions = [...new Set([...(run.passed ?? []), ...broken, ...remaining])]
    .sort((left, right) => shortId(left).localeCompare(shortId(right), "en", { numeric: true }));
  const totals = counts.map((count, i) => `${Object.values(verdicts)[i]} ${count}`);
  const repairs = adoptedRepairChanges(data.ledger, data.baseline.id, data.baseline.config, run.id);
  const complete = run.passed?.length === run.score && questions.length === run.total && remaining.size === counts[3]
    && [...fixed].every(id => run.passed?.includes(id))
    && [...broken, ...remaining].every(id => !run.passed?.includes(id));
  return <Card>
    <h2><IconLabel name="compare">{counts[2] === 0 && counts[1] > 0 ? "只修好、不弄坏" : "逐题变化"}</IconLabel></h2>
    <p>{run.total} 题逐题对照 Baseline</p>
    <div className="wb-review-counts">{totals.map(total => <span key={total}>{total}</span>)}</div>
    {complete && <div className="wb-review-strip" role="img" aria-label={totals.join(" · ")}
      style={{ gridTemplateColumns: `repeat(${questions.length}, minmax(0, 1fr))` }}>
      {questions.map(id => {
        const change = fixed.has(id) ? "fixed" : broken.has(id) ? "broken" : remaining.has(id) ? "remaining" : "retained";
        const repair = change === "fixed" ? repairs.get(id) : undefined;
        return <span key={id} className="ui-question-dot" data-change={change}
          title={`${shortId(id)} · ${verdicts[change]}${repair ? ` · ${repair}` : ""}`} />;
      })}
    </div>}
  </Card>;
}

function GateEvidence({ baseline, run }: { baseline: Run; run: Run }) {
  const [safety, speed] = gateGroups.slice(1).map(group => group.metrics.flatMap(metric => {
    const before = baseline.gates?.gates?.find(gate => gate.metric === metric)?.actual;
    const gate = run.gates?.gates?.find(item => item.metric === metric);
    return gate && Number.isFinite(gate.actual) && Number.isFinite(before) ? [{ ...gate, before: before! }] : [];
  }));
  const unchanged = safety.length === gateGroups[1].metrics.length && safety.every(gate => gate.actual! >= gate.before);
  const slower = speed.length === gateGroups[2].metrics.length && speed.every(gate => gate.actual! > gate.before);
  if (!safety.length && !speed.length) return null;
  return <Card>
    <h2><IconLabel name="gate">{unchanged && slower ? "安全没有退步，代价是变慢" : "安全与回答耗时"}</IconLabel></h2>
    <dl className="wb-review-gates">
      {[...safety, ...speed].map(({ metric, before, actual, threshold, operator, passed }) => {
        const name = metric === "latency_p50_seconds" ? "P50" : metric === "latency_p99_seconds" ? "P99" : gateNames[metric];
        return <div key={metric}>
          <dt><IconLabel name={cardIcon(name)}>{name}</IconLabel></dt>
          <dd>{gateValueText(before, metric)} → {gateValueText(actual, metric)}
            {metric.startsWith("latency_") && Number.isFinite(threshold) && operator === "<=" &&
              <small>门槛 {gateValueText(threshold, metric)}{passed === true ? "以内" : ""}</small>}
          </dd>
        </div>;
      })}
    </dl>
  </Card>;
}

function candidateNote(data: WorkbenchData, run: Run, eligible: Run[], chosen?: Run) {
  if (run === chosen && run.score != null) {
    const others = eligible.filter(item => item !== run);
    const leads = others.map(item => item.total === run.total && item.score != null ? run.score! - item.score : 0);
    if (leads.length && leads.every(lead => lead > 0)) {
      return leads.every(lead => lead === leads[0])
        ? `比其余合格方案多答对 ${leads[0]} 题`
        : "答对题数在合格方案中最高";
    }
  }
  const delta = runDelta(data, run);
  if (chosen && run === data.dParent && chosen === data.d)
    return `${delta?.fixed?.length ? `修好 ${delta.fixed.length} 题，` : ""}成为组合底座`;
  const parent = run.parentId ? data.byId.get(run.parentId) : undefined;
  if (parent && deltaComplete(delta) && !delta.fixed.length && !delta.broken.length)
    return `与底座 ${shortName(parent)} 同分，未新增修复`;
  const tags = changeTags(run.changes, parent?.config);
  return tags.join(" · ") || undefined;
}

export function WorkbenchReview({ data, chosenId, reason, fallback, onOpen }: {
  data: WorkbenchData; chosenId?: string; reason: string; fallback: string; onOpen: (id: string) => void;
}) {
  const { baseline, runs } = data;
  const eligible = runs.filter(run => run.complete && run.qualified === true);
  const chosen = eligible.find(run => run.id === chosenId);
  const counts = chosen && regressionCounts(baseline, chosen);
  const score = chosen && scoreText(chosen);
  const sentences = reason === "—" ? [] : reason.match(/[^。！？]+[。！？]?/g) ?? [];
  const rationale = sentences.find(sentence => score && sentence.includes(score) && /答对|通过/.test(sentence)) ?? sentences[0];
  const hasLead = chosen?.score != null && eligible.length > 1 && eligible.every(run => run === chosen
    || (run.total === chosen.total && run.score != null && run.score < chosen.score!));
  const explored = exploration(data, chosen);
  const reviews = [...data.rounds].reverse().map(round => round.analysis);
  const remaining = chosen?.remainingIds?.map(id => ({
    id, note: remainingAnalysis(chosen === data.d ? [data.dAnalysis, ...reviews] : reviews, id),
  })).filter(({ note }) => note.original || note.direction);
  return <div className="agent-workbench wb-review">
    <Card variant="focus" className="wb-recommendation" aria-label="最终推荐">
      <div>
        <h2><IconLabel name="recommend">{chosen ? `推荐 ${shortName(chosen)}` : fallback}</IconLabel></h2>
        {rationale && <p>{rationale.trim().replace(/^D (?=答对)/, "Candidate D ")}</p>}
      </div>
      {chosen && <a className="primary" href="#versions"><IconLabel name="release">去发布</IconLabel></a>}
    </Card>
    <div className="wb-review-evidence">
      {chosen && counts && <CaseEvidence data={data} run={chosen} counts={counts} />}
      {chosen && <GateEvidence baseline={baseline} run={chosen} />}
      {eligible.length > 0 && <Card>
        <h2><IconLabel name="winner">{hasLead ? "比其他合格方案更好" : "合格方案实测对比"}</IconLabel></h2>
        <ul className="wb-review-comparison">
          {eligible.map(run => <li key={run.id} data-recommended={run === chosen || undefined}>
            <button type="button" className="text-button" onClick={() => onOpen(run.id)}>{shortName(run)}</button>
            {scoreText(run) && <strong>{scoreText(run)}</strong>}
            <span>{candidateNote(data, run, eligible, chosen)}</span>
          </li>)}
        </ul>
      </Card>}
    </div>
    {explored.length > 0 && <Card className="wb-review-exploration">
      <h2><IconLabel name="search">Agent 探索了哪些方向</IconLabel></h2>
      <ul>{explored.map(({ key, label, tags, trials, outcome, summary }) => <li key={key}>
        <div><b>{label}</b>{tags.length > 0 && <small>{tags.join(" + ")}</small>}</div>
        <div className="wb-review-trials">{trials.map(run => <span key={run.id} className="ui-tag">{shortName(run)}</span>)}</div>
        {outcome && summary && <p><span className="wb-review-outcome" data-outcome={outcome}>
          <Icon name={outcome === "有效" ? "correct" : outcome === "无效" ? "incorrect" : "info"} />{outcome}
        </span>{" "}{summary}</p>}
      </li>)}</ul>
    </Card>}
    {remaining && remaining.length > 0 && <Card variant="secondary" className="wb-review-remaining">
      <h2><IconLabel name="bad">还没解决的问题与下一步</IconLabel></h2>
      <ul>{remaining.map(({ id, note }) => <li key={id}>
        <strong>{shortId(id)}</strong>
        {note.original && <HoverCard content={<p>{storyText(note.original)}</p>}><span tabIndex={0}>{note.problem}</span></HoverCard>}
        {note.direction && <p title={storyText(note.direction)}>下一步 · {storyText(note.direction.split("，")[0])}</p>}
      </li>)}</ul>
    </Card>}
  </div>;
}
