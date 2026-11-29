import { useEffect, useState } from "react";
import { detailJson } from "../../preload";
import { FilterCards, type FilterCard } from "../FilterCards";
import { Icon, IconLabel, type IconName } from "../icons";
import { Card, FillTagRow, Tag } from "../Primitives";
import { shortId } from "./model";
import { changeTags, dComposition, deltaComplete, idsText, scoreText, shortName, type BadCaseDiagnosis, type RouteStage, type Run, type WorkbenchData, type WorkbenchRound } from "./workbenchData";

type SchemeCard = { run: Run; title?: string; source?: string; tags: string[] };
const stages: { name: string; icon: IconName; problem?: string }[] = [
  { name: "知识库", icon: "knowledge" },
  { name: "检索候选池", icon: "search", problem: "没检索到" },
  { name: "Rerank 排序", icon: "rerank", problem: "重排未保留" },
  { name: "Top-K 交给模型", icon: "layers", problem: "被截掉" },
  { name: "生成回答", icon: "model" },
];

export function WorkbenchRoute({ data, cases, releasedId, onOpen, gateName, onAdvanced, initialSelection }: {
  data: WorkbenchData; cases: BadCaseDiagnosis[]; releasedId?: string; onOpen: (id: string) => void;
  gateName: (metric: string) => string; onAdvanced?: (round: number) => void; initialSelection?: RouteStage;
}) {
  const { baseline, rounds, d, dAdopted, dParent, dSources, trigger, byId } = data;
  const [selection, setSelection] = useState(initialSelection);
  const round = rounds.find(item => item.round === selection) ?? rounds[0];
  const isD = selection === "D" || (!round && Boolean(d));
  const outcome = isD ? d : round?.winner;
  const parent = isD ? dParent : round?.parent;
  const reference = isD ? baseline : parent;
  const diagnostics = useRouteDiagnostics(baseline, parent, cases);
  const deltaFor = (run: Run) => reference === baseline ? run.comparison : run.fromWinner;
  const released = Boolean(d && releasedId === d.id);
  const highlight = isD && !dAdopted && !released ? undefined : outcome?.id;
  const candidates = isD ? (d ? [d] : []) : round?.candidates ?? [];
  const tagsFor = (run: Run) => changeTags(run.changes, (byId.get(run.parentId ?? "") ?? parent)?.config);
  const composition = isD ? dComposition(data) : undefined;
  const qualified = isD ? trigger?.qualified_ids?.flatMap(id => byId.get(id) ?? []) ?? [] : [];
  const schemeCards: SchemeCard[] = candidates.map(run => ({ run, tags: tagsFor(run) }));
  if (isD && d) {
    if (parent) schemeCards.unshift({ run: parent, title: `底座 ${shortName(parent)}`, tags: tagsFor(parent) });
    const source = dSources[0]?.run;
    const tags = [...(composition?.merged ?? []), ...(composition?.tuning ? [composition.tuning] : [])];
    if (source && tags.length) schemeCards.splice(parent ? 1 : 0, 0, {
      run: source, title: "并入 + 调节", tags, source: `数据来自 ${shortName(source)} 实测`,
    });
    else if (tags.length) schemeCards[schemeCards.length - 1].tags = tags;
  }
  const comparison = [...new Map([
    ...(reference ? [reference] : []),
    ...(isD ? [...(parent ? [parent] : []), ...qualified, ...dSources.map(({ run }) => run)] : []),
    ...candidates,
  ].map(run => [run.id, run])).values()];

  const roundByKey = new Map<string, RouteStage>(rounds.map(item => [String(item.round), item.round]));
  if (d) roundByKey.set("D", "D");
  const filters: FilterCard[] = [
    { key: "baseline", name: "Baseline 起点", count: scoreText(baseline), icon: "baseline", disabled: true },
    ...rounds.map(item => ({ key: String(item.round), name: `Round ${item.round}`, icon: "rounds" as const,
      count: item.winner && scoreText(item.winner), note: item.winner && `${item.winner === item.parent && item.parent !== baseline ? "沿用" : "采用"} ${shortName(item.winner)}` })),
    ...(d ? [{ key: "D", name: "Candidate D", icon: "candidate" as const, count: scoreText(d),
      note: released ? "采用 Candidate D · 已发布" : dAdopted ? "采用 Candidate D" : undefined }] : []),
  ];
  const active = isD ? "D" : String(round?.round);
  const plan = isD ? data.dPlan : round?.plan;
  const engineering = Object.keys(plan?.signals?.find(signal => signal.id === "S14")?.evidence?.questions ?? {});
  return <section className="agent-workbench wb-route" aria-label="进化路线">
    <FilterCards cards={filters} active={active} label="进化轮次" className="wb-switch" onSelect={key => {
      setSelection(roundByKey.get(key));
    }} />
    {schemeCards.length > 0 && <section aria-label="本轮方案" className="wb-schemes">
      <header><h2><IconLabel name="candidate">本轮方案</IconLabel></h2>
        {reference && schemeCards.some(card => deltaComplete(deltaFor(card.run))) && <small>修好与弄坏相对 {shortName(reference)}</small>}
      </header>
      <div>{schemeCards.map(card => <RunCard key={card.title ?? card.run.id} card={card} highlighted={card.run.id === highlight}
        delta={deltaFor(card.run)} onOpen={() => onOpen(card.run.id)} />)}</div>
    </section>}
    <RunComparison runs={comparison} reference={reference} deltas={deltaFor} highlight={highlight} gateName={gateName}
      onAdvanced={!isD && round && onAdvanced ? () => onAdvanced(round.round) : undefined} />
    <AgentStrategy data={data} round={isD ? undefined : round} isD={isD} diagnostics={diagnostics} engineering={engineering} released={released} />
    {parent && diagnostics.length > 0 && <RetrievalRoute parent={parent} diagnostics={diagnostics} outcome={outcome} engineering={engineering} />}
  </section>;
}

const mechanisms: Record<string, string> = {
  top_k: "多交付证据片段，覆盖截断线附近的证据",
  query_rewrite: "用改写和多种问法补足别名召回",
  multi_query: "用多种问法扩大召回",
  rerank: "用关键词重排检验字面匹配",
  candidate_k: "扩大候选池，给重排更多证据",
  hybrid_alpha: "调高关键词权重，让精确术语更靠前",
};
function AgentStrategy({ data, round, isD, diagnostics, engineering, released }: {
  data: WorkbenchData; round?: WorkbenchRound; isD: boolean; diagnostics: BadCaseDiagnosis[]; engineering: string[]; released: boolean;
}) {
  const { baseline, d, dPlan, dParent, trigger, byId } = data;
  const plan = isD ? dPlan : round?.plan;
  const parent = isD ? dParent : round?.parent;
  const outcome = isD ? d : round?.winner;
  const risk = plan?.signals?.find(signal => signal.id === "S13")?.evidence?.candidates;
  const riskIds = [...new Set(Object.values(Array.isArray(risk) ? {} : risk ?? {}).flatMap(row => row.safety_failed ?? row.safety ?? []))].sort();
  const safety = riskIds.length ? `${isD ? "来源方案" : "上轮"} ${idsText(riskIds)} 出现安全回退。` : "";
  const score = outcome && scoreText(outcome);
  let observation = "";
  let hypothesis = "";
  let action = "";
  let summary = "";
  if (isD && d) {
    const qualified = trigger?.qualified_ids?.flatMap(id => byId.get(id) ?? []) ?? [];
    const composition = dComposition(data);
    const basis = qualified.map(run => `${shortName(run)} ${scoreText(run) ?? ""}`.trim());
    observation = [basis.length > 0 && trigger?.reason === "two_qualified" && `${basis.join("、")} 合格，触发组合评测。`, safety].filter(Boolean).join("");
    hypothesis = [composition?.merged.length && `并入 ${composition.merged.join("、")}，把更多已找到的证据交给模型。`,
      composition?.tuning && `用 ${composition.tuning} 缓解${riskIds.length ? ` ${idsText(riskIds)} 的` : ""}安全风险。`].filter(Boolean).join("");
    action = [parent && `以 ${shortName(parent)} 为底座实测组合。`, d.predicted?.length && `预计修好 ${idsText(d.predicted)}。`].filter(Boolean).join("");
    if (d.complete && score) {
      const delta = parent === baseline ? d.comparison : d.fromWinner;
      const hits = d.predicted?.filter(id => delta?.fixed?.includes(id));
      const missed = d.predicted?.filter(id => !delta?.fixed?.includes(id));
      const check = deltaComplete(delta) && d.predicted?.length
        ? `预测命中 ${hits?.length ? idsText(hits) : "0 道"}${missed?.length ? `，未兑现 ${idsText(missed)}` : ""}。` : "";
      const overall = deltaComplete(d.comparison) ? `，较 Baseline 修好 ${d.comparison.fixed.length} 道、弄坏 ${d.comparison.broken.length} 道` : "";
      const recovered = composition?.recovered.length ? `${idsText(composition.recovered)} 恢复答对。` : "";
      summary = `Candidate D ${score}${overall}${released ? "，已发布" : ""}。${check}${recovered}`;
    }
  } else if (round) {
    const miss = diagnostics.filter(row => row.result?.bad_case_fault?.code === "recall").length;
    const ranking = diagnostics.filter(row => row.result?.bad_case_fault?.code === "ranking").length;
    if (parent) {
      const bad = parent.score != null && parent.total != null ? parent.total - parent.score : undefined;
      const counts = diagnostics.length > 0 && diagnostics.length === bad
        ? [ranking > 0 && `${ranking} 道在候选池但未交给模型`, miss > 0 && `${miss} 道缺少候选证据`].filter(Boolean).join("、") : "";
      observation = [bad != null && `Agent 读了 ${shortName(parent)} 的 ${bad} 道错题${counts ? `，${counts}` : ""}。`, safety].filter(Boolean).join("");
    }
    const planned = round.candidates.filter(run => run.hypothesis);
    const directions = [...new Set(planned.flatMap(run => {
      const keys = Object.keys(run.changes ?? {});
      return keys.filter(key => key !== "multi_query" || !keys.includes("query_rewrite")).flatMap(key => mechanisms[key] ?? []);
    }))].join("；");
    const revised = plan?.actions?.some(item => item.action === "retrospect");
    const keepsRerank = revised && planned.length > 0 && planned.every(run => !Object.hasOwn(run.changes ?? {}, "rerank"));
    hypothesis = [keepsRerank && "保留原有重排。", directions && `${directions}。`].filter(Boolean).join("");
    action = planned.map(run => {
      const tags = changeTags(run.changes, (byId.get(run.parentId ?? "") ?? parent)?.config);
      return tags.length ? `${shortName(run)} ${tags.join(" + ")}` : "";
    }).filter(Boolean).join("；");
    if (action) action += "。";
    if (engineering.length) action += `${idsText(engineering)} 转工程处理。`;
    if (round.reviewed && outcome && score) {
      const same = outcome === parent && round.candidates.find(run => run.complete && run.qualified && run.score === outcome.score);
      const fail = round.candidates.filter(run => run.complete && run.qualified === false).map(run => {
        const delta = parent === baseline ? run.comparison : run.fromWinner;
        const broken = delta?.broken;
        return `${shortName(run)} ${broken?.length ? `弄坏 ${broken.length === 1 ? idsText(broken) : `${broken.length} 道`}` : "未合格"}`;
      });
      summary = [
        same && `${shortName(same)} 合格且同分`,
        `${outcome === parent && parent !== baseline ? "沿用" : "采用"} ${shortName(outcome)} ${score}`,
        ...fail,
      ].filter(Boolean).join("，") + "。";
    }
  }
  const strategy = [
    { title: "观察", icon: "search", text: observation },
    { title: "假设", icon: "thinking", text: hypothesis },
    { title: "行动", icon: "target", text: action },
  ] as const;
  if (!d && !round) return null;
  return <section className="wb-strategy" aria-label="Agent 策略">
    <h2><IconLabel name="thinking">Agent 策略</IconLabel></h2>
    {plan?.actions?.length ? <div className="wb-strategy-columns">{strategy.map(({ title, icon, text }) =>
      <Card key={title} variant="secondary"><h3><IconLabel name={icon}>{title}</IconLabel></h3><p>{text || "暂无保存记录"}</p></Card>
    )}</div> : <p className="wb-strategy-empty">暂无保存的跑前规划。</p>}
    {summary && <p className="wb-round-conclusion"><strong>本轮结论：</strong>{summary}</p>}
  </section>;
}

function useRouteDiagnostics(baseline: Run, parent: Run | undefined, cases: BadCaseDiagnosis[]) {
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
  const rows = parent === baseline ? cases : runId && saved?.id === runId ? saved.rows : [];
  return rows.filter(row => row.run_id === parent?.runId && row.result?.bad_case_fault?.diagnosis_version === "126b");
}

function RetrievalRoute({ parent, diagnostics, outcome, engineering }: {
  parent: Run; diagnostics: BadCaseDiagnosis[]; outcome?: Run; engineering: string[];
}) {
  const groups = stages.map((): BadCaseDiagnosis[] => []);
  for (const row of diagnostics) {
    const fault = row.result?.bad_case_fault;
    if (fault?.code === "recall") groups[1].push(row);
    if (fault?.code === "ranking") {
      const lostDuringRerank = fault.claim_coverage?.some(claim => claim.role !== "optional"
        && typeof claim.candidates === "number" && claim.reranked === "未进入" && claim.final === "未进入");
      groups[lostDuringRerank ? 2 : 3].push(row);
    }
  }
  if (!groups.some(rows => rows.length)) return null;
  const fixed = outcome === parent ? [] : parent.letter ? outcome?.fromWinner?.fixed : outcome?.comparison?.fixed;
  const verdict = outcome?.complete ? outcome.passed ?? fixed : undefined;
  return <Card className="wb-retrieval" aria-label="这一轮要修的题">
    <header><h2><IconLabel name="fixed">这一轮要修的题</IconLabel></h2><small>{shortName(parent)} 的证据诊断</small></header>
    <figure className="wb-retrieval-figure" aria-label="RAG 流水线">
      <svg viewBox="0 0 500 44" preserveAspectRatio="none" className="wb-retrieval-svg" aria-hidden="true">
        <path d="M50 22H450" />
        {stages.map(({ name }, index) => <rect key={name} x={100 * index + 2} y={1} width="96" height="42" rx="4" />)}
      </svg>
      <ol className="wb-retrieval-grid">{stages.map(({ name, icon, problem }, index) => {
        const rows = groups[index].sort((a, b) => shortId(a.question_id).localeCompare(shortId(b.question_id), "en", { numeric: true }));
        return <li key={name}>
          <div className="wb-stage"><IconLabel name={icon}>{name}</IconLabel></div>
          <p className="wb-stage-count">{rows.length} 道{rows.length > 0 && ` · ${problem}`}</p>
          {rows.length > 0 && <div className="wb-stage-questions">{rows.map(({ question_id: id, result }) => {
            const repaired = verdict?.includes(id);
            return <span className="wb-question-chip" data-fixed={repaired === true} key={id}
              aria-label={`${shortId(id)} · ${repaired ? "已修好" : verdict ? "仍未修好" : "等待实测"}`}
              title={[engineering.includes(id) && "转工程处理", result?.question].filter(Boolean).join(" · ")}>{shortId(id)}</span>;
          })}</div>}
        </li>;
      })}</ol>
    </figure>
  </Card>;
}

function DeltaCounts({ delta, labels }: { delta: Run["comparison"]; labels?: boolean }) {
  if (!deltaComplete(delta)) return null;
  return <span className="wb-delta"><span aria-label={`修好 ${delta.fixed.length} 道`} title="修好"><Icon name="correct" size={14} className="wb-correct" />{labels && "修好 "}{delta.fixed.length}</span>
    <span aria-label={`弄坏 ${delta.broken.length} 道`} title="弄坏"><Icon name="incorrect" size={14} className="wb-wrong" />{labels && "弄坏 "}{delta.broken.length}</span></span>;
}

function RunCard({ card, highlighted, delta, onOpen }: { card: SchemeCard; highlighted: boolean; delta: Run["comparison"]; onOpen: () => void }) {
  const { run, title = shortName(run), source, tags } = card;
  const score = run.complete && scoreText(run);
  return <article className={`ui-card wb-run${highlighted ? " wb-run-adopted" : ""}`}>
    <div><h3><IconLabel name="candidate">{title}</IconLabel></h3>{highlighted && <small>采用</small>}</div>
    {tags.length > 0 && <FillTagRow tags={tags.map(tag => tag.replace(/^Prompt Strategy /, "Prompt ").replace(" 实测过的 ", " · "))} />}
    {source && <small>{source}</small>}
    {run.complete && (score || deltaComplete(delta) || run.gates) && <div className="wb-run-facts">
      {score && <span>答对 <strong>{score}</strong></span>}<DeltaCounts delta={delta} labels />
      {run.gates && <span><Icon name="gate" size={14} />Hard Gate {run.gates.passed_count}/{run.gates.total}</span>}
    </div>}
    {!run.complete && <p>{{ running: "评测中", queued: "排队中", failed: "评测失败", generated: "待评测", skipped: "已跳过" }[run.status]}</p>}
    {!!run.targets?.length && <div className="wb-targets"><small>针对</small>{run.targets.map(id => <Tag key={id} text={shortId(id)} />)}</div>}
    <button type="button" className="text-button wb-details" aria-label={`查看 ${title} 详情`} onClick={onOpen}>查看详情 <Icon name="go" size={13} /></button>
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
    <header><h2><IconLabel name="compare">方案实测对比</IconLabel></h2>{showDelta && reference && <small>修好与弄坏相对 {shortName(reference)}</small>}
      {onAdvanced && <button type="button" className="text-button" onClick={onAdvanced}>查看高级指标</button>}</header>
    <div className="wb-table-scroll"><table>
      <thead><tr><th scope="col">方案</th><th scope="col">答对</th>{showDelta && <th scope="col">修好 / 弄坏</th>}
        {showGates && <th scope="col">Hard Gate</th>}{showLatency && <th scope="col" aria-label="回答耗时 P50">P50<span className="wb-latency-label"> 耗时</span></th>}</tr></thead>
      <tbody>{rows.map(run => <tr key={run.id} className={run.id === highlight ? "wb-highlight" : undefined}>
        <th scope="row">{shortName(run)}{run.id === highlight && <small>{run === reference ? "本轮沿用" : "本轮采用"}</small>}</th>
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
