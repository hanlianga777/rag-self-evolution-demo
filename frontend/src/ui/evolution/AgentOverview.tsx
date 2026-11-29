import { QualificationVersions } from '../../components/AgentStrategySummary';
import {storyText,recommendationOf,recommendationReason} from '../../components/EvolutionStory';
import type {EvolutionModel} from './model';
import { ChartPlot } from "../ChartPlot";
import { CountUp } from "../CountUp";
import { IconLabel } from "../icons";
import { Card, ResultIcon } from "../Primitives";
import { AgentStats, evaluationBudgetText } from "../overview/OverviewSummary";
import { shortId } from "./model";
import { idsText, scoreText, shortName, type BadCaseDiagnosis, type Run, type WorkbenchData } from "./workbenchData";

export function AgentOverview({ data, cases, chosenId, released, keepBaseline, status }: {
  data: WorkbenchData; cases: BadCaseDiagnosis[]; chosenId?: string; released: boolean; keepBaseline: boolean; status?: string;
}) {
  const { baseline, runs, budget } = data;
  const chosen = runs.find(run => run.id === chosenId && run.complete);
  const tested = runs.filter(run => run.complete);
  const rounds = new Set(tested.filter(run => run.letter !== "D").map(run => run.round)).size;
  const assessed = tested.filter(run => run.qualified != null);
  const score = chosen ? scoreText(chosen) : scoreText(baseline);
  const conclusion = chosen ? `推荐 ${chosen.name}${released ? "，已发布到线上" : ""}`
    : keepBaseline ? "最终方案：保持 Baseline" : status;

  return <div className="agent-workbench">
    {(conclusion || score || tested.length > 0 || budget) && <Card variant="focus" className="wb-summary" aria-label="实验结论">
      <dl>
        {conclusion && <div><dt><IconLabel name="recommend">实验结论</IconLabel></dt><dd>{conclusion}</dd></div>}
        {score && <div><dt><IconLabel name="correct">答对题数</IconLabel></dt><dd>{chosen && baseline.score != null && <small>{baseline.score} → </small>}{score}</dd></div>}
        {tested.length > 0 && <div><dt><IconLabel name="candidate">实测方案</IconLabel></dt><dd>{rounds > 0 && `${rounds} 轮 · `}<CountUp value={tested.length} /> 个</dd></div>}
        {assessed.length > 0 && <div><dt><IconLabel name="correct">合格方案</IconLabel></dt><dd><CountUp value={assessed.filter(run => run.qualified).length} /> 个</dd></div>}
        {budget && <div><dt><IconLabel name="budget">评测预算</IconLabel></dt><dd>{evaluationBudgetText(budget)}</dd></div>}
      </dl>
    </Card>}
    <div className="wb-overview-grid">
      <Scatter baseline={baseline} runs={tested} />
      <RepairMatrix data={data} cases={cases} />
    </div>
  </div>;
}

function Scatter({ baseline, runs }: { baseline: Run; runs: Run[] }) {
  const points = [baseline, ...runs].filter(run => run.complete && run.score != null && run.p50 != null && (run === baseline || run.qualified != null));
  if (!points.includes(baseline) || points.length < 2) return null;
  const maxTime = Math.max(...points.map(run => run.p50!));
  const timeStep = Math.max(1, Math.ceil(maxTime / 4));
  const xMax = timeStep * 4;
  const scores = points.map(run => run.score!);
  const scoreStep = Math.max(1, Math.ceil((Math.max(...scores) - Math.min(...scores)) / 4));
  const yMin = Math.max(0, Math.floor((Math.min(...scores) - 1) / scoreStep) * scoreStep);
  const yMax = Math.ceil((Math.max(...scores) + 1) / scoreStep) * scoreStep;
  const y = (value: number) => 100 * (yMax - value) / (yMax - yMin);
  const yTicks = Array.from({ length: 1 + (yMax - yMin) / scoreStep }, (_, index) => yMin + index * scoreStep);
  const title = "答对题数与回答耗时";
  const chartPoints = points.map(run => ({ run, x: 100 * run.p50! / xMax, y: y(run.score!),
    text: `${shortName(run)} · ${run.score} 题 · P50 ${run.p50!.toFixed(1)} 秒${run === baseline ? "" : run.qualified ? " · 合格" : " · 不合格"}` }));

  return <Card className="wb-scatter" aria-label={title}>
    <header><h2><IconLabel name="overview">{title}</IconLabel></h2><div className="wb-scatter-legend"><span><i className="is-qualified" />合格</span><span><i />不合格</span></div></header>
    <figure aria-label={title}>
      <ChartPlot className="wb-plot" points={chartPoints}>
        {yTicks.map(tick => <div key={tick} className="wb-scatter-gridline" style={{ top: `${y(tick)}%` }}><span>{tick}</span></div>)}
        {chartPoints.map(({ run, x, y, text }) => <div key={run.id} role="img" aria-label={text} tabIndex={0} title={text}
          className={`wb-point${run === baseline ? " baseline" : ""}${run.qualified ? " is-qualified" : ""}${run.letter === "D" ? " is-d" : ""}`}
          style={{ left: `${x}%`, top: `${y}%` }}><i /><span className={x > 69 ? "left" : ""}>{shortName(run)}</span></div>)}
        {Array.from({ length: 5 }, (_, index) => <span className="wb-time-tick" key={index} style={{ left: `${index * 25}%` }}>{index * timeStep}</span>)}
      </ChartPlot>
      <figcaption>横轴为回答耗时 P50（秒），纵轴为答对题数。</figcaption>
    </figure>
  </Card>;
}

function RepairMatrix({ data, cases }: { data: WorkbenchData; cases: BadCaseDiagnosis[] }) {
  const { baseline, rounds, d } = data;
  const byQuestion = new Map(cases.filter(row => row.run_id === baseline.id && row.question_id).map(row => [row.question_id, row]));
  const ids = [...byQuestion.keys()].sort((a, b) => shortId(a).localeCompare(shortId(b), "en", { numeric: true }));
  const columns = [
    { label: "Baseline", run: baseline },
    ...rounds.filter(round => round.winner).map(({ round, winner }) => ({ label: `Round ${round} · ${winner === baseline ? baseline.name : winner!.letter}`, run: winner! })),
    ...(d?.complete && d.passed ? [{ label: "D", run: d }] : []),
  ];
  if (!baseline.complete || !ids.length || baseline.total == null || baseline.score !== baseline.total - ids.length
    || columns.length < 2 || columns.some(({ run }) => run !== baseline && !Array.isArray(run.passed))) return null;
  const awarded = columns.map(({ run }) => new Set(ids.filter(id => run.passed?.includes(id))));
  const remaining = ids.filter(id => !awarded.at(-1)!.has(id));
  const gains = awarded.slice(1).flatMap((now, index) => {
    const gained = [...now].filter(id => !awarded[index].has(id)).length;
    return gained ? [`${columns[index + 1].label.split(" · ")[0]} 修好 ${gained} 道`] : [];
  });
  const heading = `${ids.length} 道 Bad Case 的修复进度`;
  return <Card className="wb-matrix" aria-label={heading}>
    <h2><IconLabel name="fixed">{heading}</IconLabel></h2>
    <table>
      <thead><tr><th scope="col">题号</th>{columns.map(({ label }) => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{ids.map(id => <tr key={id}>
        <th scope="row" title={byQuestion.get(id)?.result?.question}>{shortId(id)}</th>
        {awarded.map((set, index) => <td key={columns[index].label} className={set.has(id) ? "is-correct" : "is-wrong"}><span role="img" aria-label={set.has(id) ? "答对" : "答错"} className={set.has(id) ? "wb-correct" : "wb-wrong"}>{<ResultIcon result={set.has(id) ? "correct" : "incorrect"} decorative />}</span></td>)}
      </tr>)}</tbody>
    </table>
    <p>{[...gains, remaining.length ? `${idsText(remaining)} 仍未修好` : "Baseline 错题已全部修好"].join("，")}。</p>
  </Card>;
}

export function LegacyAgentOverview({experiment,model,evaluation,chosenId,released,status}: {
 experiment:any;model:EvolutionModel;evaluation:any;chosenId?:string;released:boolean;status:string;cases:any[];onCase:(row:any)=>void;
}) {
 const views=[...model.rounds.flatMap(r=>r.candidates),...(model.d?[model.d]:[])];
 const chosen=views.find(c=>c.id===chosenId);
 const assessed=views.filter(c=>c.complete && c.qualified !== null);
 const counts = new Map<string, { total: number; qualified: number }>();
 for (const item of assessed) {
  const version = item.qualificationVersion || '—';
  const count = counts.get(version) ?? { total: 0, qualified: 0 };
  count.total += 1;
  if (item.qualified === true) count.qualified += 1;
  counts.set(version, count);
 }
 const selected=experiment?.candidates?.find((c:any)=>c.id===chosenId);
 const recommendation=recommendationOf(experiment),keepBaseline=recommendation.status==='Recommended' && !recommendation.recommended_candidate;
 const baselineCorrect=typeof evaluation.result?.total==='number' && typeof evaluation.result?.bad_case_count==='number'?evaluation.result.total-evaluation.result.bad_case_count:null;
 const candidateCorrect=chosen?.complete ? chosen.correct : null;
 const scoreTransition=baselineCorrect!=null && candidateCorrect!=null ? `${baselineCorrect} → ${candidateCorrect}` : candidateCorrect ?? baselineCorrect ?? '—';
 return <div className="agent-overview"><section className="agent-overview-result ui-card" aria-label="Agent 结果"><div><h2>{chosen?`${released?'推荐并已发布':'最终推荐'} ${chosen.name}`:keepBaseline?'最终方案：保持 Baseline':'最终方案尚未形成'}</h2>{keepBaseline?<p>Baseline 答对 {baselineCorrect ?? '—'} / {evaluation.result?.total ?? '—'}；本轮没有推荐 Candidate。</p>:<p>答对 {scoreTransition}；新增 Bad Case {chosen?.complete?chosen.newFailures ?? '—':'—'}；上线门槛 {chosen?.gates?`${chosen.gates.passed}/${chosen.gates.total}`:'—'}。</p>}</div>{[...counts].map(([version, count]) => <p key={version}>主判定 {version} · {count.qualified}/{count.total} 个已判定方案合格</p>)}{chosen?.complete && <QualificationVersions result={selected?.result}/>}<AgentStats rounds={model.rounds.length} candidates={experiment?.candidates?.length || 0} budget={model.budget} status={{kind:released?'released':keepBaseline?'completed':chosen?'recommended':undefined,text:status}}/></section>
 {!chosen && !keepBaseline && experiment?.result?.processing_progress && <p className="ui-body-muted">修复 {experiment.result.processing_progress.fixed_question_ids?.length ?? '—'} 题 · 待处理 {experiment.result.processing_progress.remaining_question_ids?.length ?? '—'} 题</p>}
 {!keepBaseline && experiment?.coverage_plan?.status==='incomplete' && <p className="ui-body-muted">规划未完成：{experiment.coverage_plan.covered_count}/{experiment.coverage_plan.total} 道已有 Candidate 覆盖。</p>}
 <section className="ui-card agent-overview-params" aria-label="最终改动的参数"><h3>相对 Baseline 的参数变化</h3>{chosen?.params.length?<dl className="plain-parameter-diff">{chosen.params.map(p=><div key={p.key}><dt>{p.label}</dt><dd>{p.from && p.from !== '—' ? `${p.from} → ${p.to}` : p.to}</dd></div>)}</dl>:<p className="ui-body-muted">{keepBaseline?'保持 Baseline，参数不变。':'最终参数变化尚未形成。'}</p>}<p>优化思路：{selected?storyText(selected.reasoning?.core_idea || selected.reasoning?.hypothesis):keepBaseline?recommendationReason(experiment):'等待各轮保存结果后确定。'}</p></section>
 <section className="ui-card agent-overview-rules" aria-label="Agent 原则"><p>只在白名单里调；方向互不相同；修好不能抵消弄坏；事先预测、事后对账。</p></section></div>;
}
