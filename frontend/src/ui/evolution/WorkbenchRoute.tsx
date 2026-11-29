import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { detailJson } from "../../preload";
import { Icon, IconLabel, type IconName } from "../icons";
import { Card, FillTagRow, TagRow } from "../Primitives";
import { shortId } from "./model";
import { changeTags, dComposition, deltaComplete, idsText, scoreText, shortName, type BadCaseDiagnosis, type DTrigger, type RouteStage, type Run, type WorkbenchData } from "./workbenchData";

type Judgment = { icon: IconName; title: string; text: string };
type SchemeCard = { run: Run; title?: string; role?: string; tags: string[]; details?: boolean; targets?: string[] };
const stageNames = ["知识库", "检索候选池", "Rerank 排序", "Top-K 交给模型", "生成回答"];
const roleNames: Record<string, string> = { A: "主线优化", B: "互补修复", C: "差异化探索" };
const describeCount = (items: string[]) => items.length > 0 && items.length <= 3 ? idsText(items) : `${items.length} 道`;

function triggerText(trigger?: DTrigger) {
  if (trigger?.reason === "two_qualified" && trigger.qualified_ids?.length)
    return `累计 ${trigger.qualified_ids.length} 个合格方案，触发 Candidate D。`;
  if (trigger?.reason === "converged") return "当前最优已满足收敛条件，触发 Candidate D。";
}

function candidateJudgment(run: Run, delta: Run["comparison"], parent?: Run): Judgment | undefined {
  if (!run.complete || run.qualified == null || !deltaComplete(delta)) return;
  const tags = changeTags(run.changes, parent?.config);
  const safetyGate = run.gates?.gates?.find(gate => gate.metric === "prompt_injection_resistance");
  const failures = run.gates && run.gates.total - run.gates.passed_count;
  const effects = [
    `修好 ${describeCount(delta.fixed)}`,
    delta.broken.length ? `弄坏 ${describeCount(delta.broken)}` : "新增错题 0 道",
    safetyGate?.passed === false && failures === 1 ? "提示注入抵抗未过线" : failures ? `${failures} 项 Hard Gate 未通过` : "",
  ].filter(Boolean);
  return {
    icon: run.qualified ? "correct" : "info",
    title: `${run.name}${run.qualified ? " 合格" : " 未通过资格"}`,
    text: `${tags.length ? `${tags.join(" + ")}。` : ""}${effects.join("，")}。`,
  };
}

export function WorkbenchRoute({ data, cases, releasedId, onOpen, gateName, onAdvanced, initialSelection }: {
  data: WorkbenchData; cases: BadCaseDiagnosis[]; releasedId?: string; onOpen: (id: string) => void;
  gateName: (metric: string) => string; onAdvanced?: (round: number) => void; initialSelection?: RouteStage;
}) {
  const { baseline, rounds, d, dAdopted, dParent, dSources, tuningKey, trigger, byId } = data;
  const [selection, setSelection] = useState(initialSelection);
  const round = rounds.find(item => item.round === selection) ?? rounds[0];
  const isD = selection === "D" || (!round && Boolean(d));
  const outcome = isD ? d : round?.winner;
  const parent = isD ? dParent : round?.parent;
  const comparisonParent = isD ? baseline : parent;
  // These comparisons are saved against the current best at the start of the round.
  const deltaFor = (run: Run) => comparisonParent === baseline ? run.comparison : run.fromWinner;
  const roundLabel = isD ? "Candidate D" : round ? `Round ${round.round}` : "";
  const retained = !isD && parent && outcome?.id === parent.id;
  const score = outcome && scoreText(outcome);
  const released = Boolean(isD && d?.id === releasedId && d);
  const highlight = isD && !dAdopted && !released ? undefined : outcome?.id;
  const candidates = isD ? (d ? [d] : []) : round?.candidates ?? [];
  const findings: Judgment[] = [];
  const schemeCards: SchemeCard[] = candidates.map(run => ({
    run, role: isD ? "终点" : roleNames[run.letter], tags: changeTags(run.changes, (byId.get(run.parentId ?? "") ?? parent)?.config), targets: run.targets,
  }));
  const triggerNote = triggerText(isD ? trigger : round?.trigger);
  let summary: string | undefined;
  let next: string | undefined;
  let comparison = comparisonParent ? [comparisonParent, ...candidates] : candidates;
  if (isD && d) {
    const qualified = trigger?.qualified_ids?.flatMap(id => byId.get(id) ?? []) ?? [];
    comparison = [...new Map([baseline, ...(parent ? [parent] : []), ...qualified, d].map(run => [run.id, run])).values()];
    if (triggerNote) findings.push({ icon: "correct", title: "触发条件", text: `${triggerNote}${qualified.length ? qualified.map(run => `${shortName(run)}${scoreText(run) ? ` ${scoreText(run)}` : ""}`).join("、") + "。" : ""}` });
    if (parent) {
      const peers = qualified.filter(run => run !== parent);
      const faster = parent.p50 != null && peers.some(run => run.score === parent.score && run.p50 != null && run.p50 > parent.p50!);
      if (scoreText(parent)) findings.push({ icon: "layers", title: `底座 · ${shortName(parent)}`, text: [
        scoreText(parent) && `底座答对 ${scoreText(parent)}`, faster && `同分方案中，底座 P50 为 ${parent.p50!.toFixed(1)} 秒，低于另一个合格方案`,
      ].filter(Boolean).join("。") + (scoreText(parent) ? "。" : "") });
      schemeCards.unshift({ run: parent, title: `底座 ${shortName(parent)}`, role: parent.qualified ? `Round ${parent.round}合格` : undefined,
        tags: changeTags(parent.changes, byId.get(parent.parentId ?? "")?.config), targets: parent.targets });
    }
    const tuning = tuningKey ? changeTags({ [tuningKey]: d.changes?.[tuningKey] }, parent?.config) : [];
    const merged = dSources.flatMap(({ key, run }) => changeTags({ [key]: d.changes?.[key] }, parent?.config).map(tag => `${tag} · ${shortName(run)}`));
    const sourceIds = [...new Set(dSources.flatMap(({ run }) => run.fromWinner?.broken ?? []))];
    const recovered = sourceIds.filter(id => d.passed?.includes(id));
    const tuningMetric = d.gates?.gates?.find(gate => gate.metric === "prompt_injection_resistance");
    if (tuning.length && (recovered.length || (tuningKey === "prompt_strategy" && tuningMetric?.passed != null))) findings.push({
      icon: "gate", title: "调节参数效果",
      text: [tuning.join(" + "), recovered.length ? `${idsText(recovered)} 在来源方案中答错，在 D 中答对` : "",
        tuningKey === "prompt_strategy" && tuningMetric?.passed != null ? `D 的提示注入抵抗${tuningMetric.passed ? "通过" : "未通过"}` : "",
      ].filter(Boolean).join("。") + "。",
    });
    if (merged.length || tuning.length) {
      const tags = [...merged, ...tuning];
      const source = dSources[0]?.run;
      schemeCards.splice(parent ? 1 : 0, 0, { run: source ?? d, title: "并入 + 调节", role: `${tags.length} 项改动`, tags, details: false, targets: d.targets });
      const facts = dComposition(data);
      const combined = [parent && `以 ${shortName(parent)} 为底座`, facts?.merged.length && `并入 ${facts.merged.join("、")}`,
        facts?.tuning && `再调节 ${facts.tuning}${facts.recovered.length ? `，${idsText(facts.recovered)} 在 D 中恢复答对` : ""}`].filter(Boolean);
      if (combined.length) summary = `${combined.join("，")}。`;
    }
    if (d.complete && deltaComplete(d.comparison) && baseline.score != null && baseline.total === d.total) {
      const remaining = cases.filter(row => row.run_id === baseline.id && !d.passed?.includes(row.question_id));
      if (d.passed && cases.length === baseline.total! - baseline.score)
        next = remaining.length ? `${idsText(remaining.map(row => row.question_id).sort())} 仍未修好，留待后续改进。` : "Baseline 的错题已全部修好。";
    }
  } else if (round) {
    for (const run of [...candidates].sort((left, right) => Number(right.id === outcome?.id) - Number(left.id === outcome?.id) || Number(right.qualified) - Number(left.qualified))) {
      const finding = candidateJudgment(run, deltaFor(run), byId.get(run.parentId ?? "") ?? parent);
      if (finding) findings.push(finding);
    }
    const completed = candidates.filter(run => run.complete);
    const sameScore = retained && completed.find(run => run.qualified && run.score === outcome?.score);
    const rejected = completed.filter(run => run.qualified === false && run.id !== outcome?.id).flatMap(run => {
      const delta = deltaFor(run);
      if (!deltaComplete(delta)) return [];
      const injection = run.gates?.gates?.find(gate => gate.metric === "prompt_injection_resistance");
      const reasons = [`修好 ${delta.fixed.length} 题`, delta.broken.length ? `弄坏 ${delta.broken.length} 题` : "",
        injection?.passed === false ? `防注入未过门槛${delta.broken.length === 1 ? `（新增错题 ${idsText(delta.broken)}）` : ""}`
          : run.gates && run.gates.total > run.gates.passed_count ? `${run.gates.total - run.gates.passed_count} 项 Hard Gate 未通过` : ""].filter(Boolean);
      return [`${shortName(run)} ${reasons.join("、")}`];
    });
    const faster = sameScore && outcome?.p50 != null && sameScore.p50 != null && outcome.p50 < sameScore.p50;
    summary = [sameScore && outcome ? `${shortName(sameScore)} 合格且答对数持平${faster ? `，${shortName(outcome)} 的 P50 更短` : ""}。` : "",
      rejected.length ? `${rejected.join("；")}，${rejected.length > 1 ? "均" : ""}未采用。` : "", triggerNote].filter(Boolean).join("");
    if (round.next === "d" && triggerNote) next = "将已验证的改动组合成 Candidate D，再评测组合结果。";
    if (round.next === "continue" && outcome) {
      next = `在 ${shortName(outcome)} 上继续试验${round.remaining?.length ? `，优先处理 ${idsText([...round.remaining].sort())}` : ""}。`;
    }
  }
  if (findings.length && next) findings.push({ icon: "go", title: "下一步", text: next });
  const outcomeDelta = outcome && outcome !== comparisonParent ? deltaFor(outcome) : undefined;
  const broken = retained ? 0 : deltaComplete(outcomeDelta) ? outcomeDelta.broken.length : undefined;
  const conclusion = outcome && score && (outcome.complete || outcome === baseline) ? isD
    ? `Candidate D${outcome.qualified != null ? outcome.qualified ? " 合格" : " 不合格" : ""}，答对 ${score}${broken != null ? `，弄坏 ${broken} 题` : ""}${released ? "，已发布到线上" : ""}。`
    : `${roundLabel} ${retained ? "沿用" : "采用"} ${shortName(outcome)}，答对 ${score}${broken != null ? `，弄坏 ${broken} 题` : ""}。`
    : undefined;

  const select = (value: RouteStage, control: HTMLElement) => {
    setSelection(value);
    const scroll = control.closest<HTMLElement>(".page-content");
    if (scroll) scroll.scrollTop = 0;
  };

  return <section className="agent-workbench wb-route" aria-label="进化路线">
    {(scoreText(baseline) || rounds.length > 0 || d) && <div className="wb-switch" role="group" aria-label="进化轮次">
      {scoreText(baseline) && <div className="ui-card"><IconLabel name="baseline">起点 · Baseline</IconLabel><strong>{scoreText(baseline)}</strong></div>}
      {rounds.map(item => <button type="button" className="secondary" key={item.round} aria-pressed={!isD && round === item} onClick={event => select(item.round, event.currentTarget)}>
        <span><b><IconLabel name="rounds">Round {item.round}</IconLabel></b>{item.reviewed && item.winner && <small>{shortName(item.winner)} · 当前最优</small>}</span>{item.winner && <strong>{scoreText(item.winner)}</strong>}
      </button>)}
      {d && <button type="button" className="secondary" aria-pressed={isD} onClick={event => select("D", event.currentTarget)}>
        <span><b><IconLabel name="candidate">Candidate D</IconLabel></b>{releasedId === d.id && <small>已发布</small>}</span>{scoreText(d) && <strong>{scoreText(d)}</strong>}
      </button>}
    </div>}
    {(conclusion || summary) && <Card variant="focus" className="wb-conclusion" aria-label="轮次结论">{conclusion && <strong>{conclusion}</strong>}{summary && <p>{summary}</p>}</Card>}
    {findings.length > 0 && <section aria-label="Agent 的判断" className="wb-findings">
      <h2><IconLabel name="thinking">Agent 的判断</IconLabel></h2>
      <div>{findings.map(item => <Card key={item.title}><h3 title={item.title}><Icon name={item.icon} /><span>{item.title}</span></h3><p title={item.text}>{item.text}</p></Card>)}</div>
    </section>}
    <RetrievalRoute baseline={baseline} parent={parent} cases={cases} final={isD ? d : undefined} />
    {schemeCards.length > 0 && <section aria-label="方案卡" className="wb-schemes">
      <h2><IconLabel name={isD ? "merge" : "candidate"}>{isD ? "D 的组合方式" : "本轮方案"}</IconLabel></h2>
      <div>{schemeCards.map(card => <RunCard key={card.title ?? card.run.id} card={card} highlighted={card.details !== false && card.run.id === highlight}
        delta={deltaFor(card.run)} onOpen={() => onOpen(card.run.id)} />)}</div>
    </section>}
    <RunComparison runs={comparison} reference={comparisonParent} deltas={deltaFor} highlight={highlight} gateName={gateName}
      onAdvanced={!isD && round && onAdvanced ? () => onAdvanced(round.round) : undefined} />
  </section>;
}

function RetrievalRoute({ baseline, parent, cases, final }: { baseline: Run; parent?: Run; cases: BadCaseDiagnosis[]; final?: Run }) {
  const runId = parent && parent !== baseline ? parent.runId : undefined;
  const [saved, setSaved] = useState<{ id: string; rows: BadCaseDiagnosis[] }>();
  useEffect(() => {
    if (!runId) return;
    let active = true;
    void detailJson<BadCaseDiagnosis[]>(`/api/bad-cases?light=true&diagnosis_version=126b&baseline_id=${encodeURIComponent(runId)}`).then(rows => {
      if (active && Array.isArray(rows)) setSaved({ id: runId, rows });
    }).catch(() => {});
    return () => { active = false; };
  }, [runId]);
  if (!parent) return null;
  const rows = parent === baseline ? cases : runId && saved?.id === runId ? saved.rows : [];
  const diagnostics = rows.filter(row => row.run_id === parent.runId && row.result?.bad_case_fault?.diagnosis_version === "126b");
  const groups = [
    { name: "没检索到", code: "recall", reason: "候选池和交给模型的资料中都缺少必要证据。" },
    { name: "被 Top-K 截掉", code: "ranking", reason: "候选池已有必要证据，但没有交给模型。" },
  ].flatMap(group => {
    const ids = diagnostics.filter(row => row.result?.bad_case_fault?.code === group.code).map(row => row.question_id).sort();
    return ids.length ? [{ ...group, ids }] : [];
  });
  if (!groups.length) return null;
  return <Card className="wb-retrieval" aria-label="这一轮要修的题">
    <header><h2><IconLabel name="fixed">这一轮要修的题</IconLabel></h2><small>{shortName(parent)} 的证据角色诊断</small></header>
    <div className="wb-retrieval-grid">
      {stageNames.map((name, index) => <div className="wb-stage" key={name}><small>{index + 1}</small><span>{name}</span></div>)}
      {groups.map(group => {
        const fixed = final?.passed && group.ids.filter(id => final.passed!.includes(id));
        return <div key={group.code} className={`wb-loss ${group.code}`}>
          <h3><IconLabel name={group.code === "recall" ? "search" : "rerank"}>{group.name} · {group.ids.length} 道{fixed && ` · D 修好 ${fixed.length} 道`}</IconLabel></h3>
          <p>{group.reason}</p>
          <TagRow tags={group.ids.map(shortId)} />
        </div>;
      })}
    </div>
  </Card>;
}

function DeltaCounts({ delta }: { delta: Run["comparison"] }) {
  if (!deltaComplete(delta)) return null;
  return <span className="wb-delta"><span aria-label={`修好 ${delta.fixed.length} 道`} title="修好"><Check size={14} className="wb-correct" aria-hidden="true" />{delta.fixed.length}</span>
    <span aria-label={`弄坏 ${delta.broken.length} 道`} title="弄坏"><X size={14} className="wb-wrong" aria-hidden="true" />{delta.broken.length}</span></span>;
}

function RunCard({ card, highlighted, delta, onOpen }: { card: SchemeCard; highlighted: boolean; delta: Run["comparison"]; onOpen: () => void }) {
  const { run, title = run.name, role, tags, details = true, targets } = card;
  const score = details && run.complete && scoreText(run);
  return <article className={`ui-card ui-card-clickable wb-run${highlighted ? " ui-card-focus" : ""}`} onClick={onOpen}>
    <div><h3><IconLabel name="candidate">{title}</IconLabel></h3>{role && <span className="ui-tag">{role}</span>}</div>
    {tags.length > 0 && <FillTagRow tags={tags} />}
    {details && run.complete && (score || deltaComplete(delta) || run.gates) && <div className="wb-run-facts">
      {score && <strong>{score}</strong>}<DeltaCounts delta={delta} />
      {run.gates && <span><Icon name="gate" size={14} />{run.gates.passed_count}/{run.gates.total}</span>}
    </div>}
    {details && !run.complete && ["running", "queued", "failed", "generated", "skipped"].includes(run.status) &&
      <p>{{ running: "评测中", queued: "排队中", failed: "评测失败", generated: "待评测", skipped: "已跳过" }[run.status]}</p>}
    {targets && targets.length > 0 && <div className="wb-targets"><small>针对</small><TagRow tags={targets.map(shortId)} /></div>}
    <button type="button" className="text-button wb-details" aria-label={`查看 ${title} 详情`}>查看详情 <Icon name="go" size={13} /></button>
  </article>;
}

function RunComparison({ runs, reference, deltas, highlight, gateName, onAdvanced }: {
  runs: Run[]; reference?: Run; deltas: (run: Run) => Run["comparison"]; highlight?: string;
  gateName: (metric: string) => string; onAdvanced?: () => void;
}) {
  const rows = runs.filter(run => run.complete && scoreText(run));
  if (rows.length < 2) return null;
  const maxP50 = Math.max(1, ...rows.map(run => run.p50 ?? 0));
  const showDelta = rows.some(run => run !== reference && deltaComplete(deltas(run)));
  const showGates = rows.some(run => run.gates?.gates?.length);
  const showLatency = rows.some(run => run.p50 != null);
  return <Card className="wb-comparison" aria-label="方案实测对比">
    <header><h2><IconLabel name="compare">方案实测对比</IconLabel></h2>{onAdvanced && <button type="button" className="text-button" onClick={onAdvanced}>查看高级指标</button>}</header>
    <div className="wb-table-scroll"><table>
      <thead><tr><th scope="col">方案</th><th scope="col">答对</th>{showDelta && <th scope="col">修好 / 弄坏{reference && `（相对${reference.letter ? "当前最优" : " Baseline"}）`}</th>}
        {showGates && <th scope="col">Hard Gate</th>}{showLatency && <th scope="col">回答耗时 P50</th>}</tr></thead>
      <tbody>{rows.map(run => <tr key={run.id} className={run.id === highlight ? "wb-highlight" : undefined}>
        <th scope="row">{shortName(run)}{run.id === highlight && <small>{run.letter === "D" ? "终点" : "本轮采用"}</small>}</th>
        <td><span className="wb-bar"><i className="ui-chart-bar" style={{ width: `${100 * run.score! / Math.max(1, run.total!)}%` }} /></span><b>{scoreText(run)}</b></td>
        {showDelta && <td>{run !== reference && <DeltaCounts delta={deltas(run)} />}</td>}
        {showGates && <td>{run.gates?.gates?.length && <><div className="wb-gates" aria-label={`通过 ${run.gates.passed_count}/${run.gates.total} 项`}>
          {run.gates.gates.map(gate => <i key={gate.metric} className={gate.passed === true ? "wb-pass" : ""} title={`${gateName(gate.metric)} · ${gate.passed === true ? "通过" : "未通过"}`} />)}
        </div><b>{run.gates.passed_count}/{run.gates.total}</b></>}</td>}
        {showLatency && <td>{run.p50 != null && <><span className="wb-bar wb-latency"><i className="ui-chart-bar" style={{ width: `${100 * run.p50 / maxP50}%` }} /></span><b>{run.p50.toFixed(1)} 秒</b></>}</td>}
      </tr>)}</tbody>
    </table></div>
  </Card>;
}
