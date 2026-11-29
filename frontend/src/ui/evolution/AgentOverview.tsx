import type { ReactNode } from "react";
import { pipelineValue } from "../../display";
import { QualificationVersions } from "../../components/AgentStrategySummary";
import { storyText, recommendationOf, recommendationReason } from "../../components/EvolutionStory";
import { CountUp } from "../CountUp";
import { HoverCard } from "../HoverCard";
import { Icon, IconLabel, type IconName } from "../icons";
import { Card, ResultIcon } from "../Primitives";
import { AgentStats } from "../overview/OverviewSummary";
import { shortId, type EvolutionModel } from "./model";
import { adoptedRepairChanges } from "./repairAttribution";
import { dComposition, idsText, regressionCounts, scoreText, shortName, type BadCaseDiagnosis, type RouteStage, type Run, type WorkbenchData, type WorkbenchRound } from "./workbenchData";

export function AgentOverview({ data, cases, chosenId, released, keepBaseline, status, onRoute }: {
  data: WorkbenchData; cases: BadCaseDiagnosis[]; chosenId?: string; released: boolean; keepBaseline: boolean; status?: string;
  onRoute: (stage: RouteStage) => void;
}) {
  const { baseline, runs } = data;
  const chosen = runs.find(run => run.id === chosenId && run.complete);
  const tested = runs.filter(run => run.complete);
  const rounds = new Set(tested.filter(run => run.letter !== "D").map(run => run.round)).size;
  const counts = chosen && regressionCounts(baseline, chosen);
  const badCount = counts && counts[1] + counts[3];
  const score = chosen ? scoreText(chosen) : scoreText(baseline);
  const outcome = chosen ? (released ? `${shortName(chosen)} 已上线` : `推荐 ${shortName(chosen)}`) : undefined;
  const conclusion = counts && badCount
    ? `Agent 修好了 ${badCount} 道 Bad Case 中的 ${counts[1]} 道，新增错题 ${counts[2]}，${outcome}。`
    : outcome || (keepBaseline ? "最终方案：保持 Baseline" : status);
  const byQuestion = new Map(cases.filter(row => row.run_id === baseline.id && row.question_id).map(row => [row.question_id, row]));
  const ids = [...byQuestion.keys()].sort((a, b) => shortId(a).localeCompare(shortId(b), "en", { numeric: true }));
  const hasBaselineCases = baseline.complete && ids.length > 0 && baseline.total != null && baseline.score === baseline.total - ids.length;

  return <div className="agent-workbench wb-overview">
    {(conclusion || score || tested.length > 0) && <Card variant="focus" className="wb-summary" aria-label="实验结论">
      {conclusion && <p>{conclusion}</p>}
      <dl>
        {counts && badCount != null && <div><dt><IconLabel name="fixed">修好</IconLabel></dt><dd><CountUp value={counts[1]} />/{badCount}</dd></div>}
        {counts && <div><dt><IconLabel name="bad">新增错题</IconLabel></dt><dd><CountUp value={counts[2]} /></dd></div>}
        {score && <div><dt><IconLabel name="correct">答对</IconLabel></dt><dd>{chosen && baseline.score != null && `${baseline.score} → `}<CountUp value={(chosen ?? baseline).score!} />/{(chosen ?? baseline).total}</dd></div>}
        {tested.length > 0 && <div><dt><IconLabel name="candidate">实测方案</IconLabel></dt><dd>{rounds > 0 && `${rounds} 轮 · `}<CountUp value={tested.length} /> 个</dd></div>}
      </dl>
    </Card>}
    {hasBaselineCases && chosen?.passed && <RepairGroups data={data} chosen={chosen} ids={ids} byQuestion={byQuestion} />}
    <OverviewRoute data={data} published={released ? chosen : undefined} onRoute={onRoute} />
    {hasBaselineCases && <RepairMatrix data={data} ids={ids} byQuestion={byQuestion} />}
  </div>;
}

function RepairGroups({ data, chosen, ids, byQuestion }: { data: WorkbenchData; chosen: Run; ids: string[]; byQuestion: Map<string, BadCaseDiagnosis> }) {
  const repairs = adoptedRepairChanges(data.ledger, data.baseline.id, data.baseline.config, chosen.id);
  const fixed = new Set(chosen.passed);
  const remaining = ids.filter(id => !fixed.has(id));
  const groups: { code: string; title: string; icon: IconName }[] = [
    { code: "ranking", title: "排名靠后、没交给模型", icon: "rerank" },
    { code: "recall", title: "没检索到", icon: "search" },
  ];
  const otherCodes = new Set(ids.map(id => byQuestion.get(id)?.result?.bad_case_fault?.code).filter(code => code !== "ranking" && code !== "recall"));
  return <section className="wb-overview-section" aria-labelledby="wb-repairs-title">
    <h2 id="wb-repairs-title"><IconLabel name="fixed">Agent 解决了哪些问题</IconLabel></h2>
    <div className="wb-repair-groups">
      {[...groups, ...(otherCodes.size ? [{ code: "other", title: "其他问题", icon: "bad" as const }] : [])].map(({ code, title, icon }) => {
        const questions = ids.filter(id => {
          const fault = byQuestion.get(id)?.result?.bad_case_fault?.code;
          return code === "other" ? otherCodes.has(fault) : fault === code;
        });
        if (!questions.length) return null;
        const changes = new Map<string, string[]>();
        for (const id of questions) {
          const change = fixed.has(id) && repairs.get(id);
          if (change) changes.set(change, [...(changes.get(change) ?? []), id]);
        }
        return <Card key={code} className="wb-repair-card" aria-label={title}>
          <h3><IconLabel name={icon}>{title} · {questions.length} 道</IconLabel></h3>
          <p className="wb-repair-count"><strong>{questions.filter(id => fixed.has(id)).length}</strong> 道修好</p>
          <div className="wb-repair-tags">{questions.map(id => <span className="ui-tag" key={id}>
            <Icon name={fixed.has(id) ? "correct" : "incorrect"} label={fixed.has(id) ? "已修好" : "仍未修好"} className={fixed.has(id) ? "wb-correct" : ""} />{shortId(id)}
          </span>)}</div>
          {changes.size > 0 && <dl className="wb-repair-changes"><dt>靠什么修好</dt>{[...changes].map(([change, ids]) =>
            <dd key={change}><b>{idsText(ids)}</b><span>{change}</span></dd>
          )}</dl>}
        </Card>;
      })}
      {remaining.length > 0 && <Card variant="secondary" className="wb-repair-card wb-open-cases" aria-label="仍未修好">
        <h3><IconLabel name="bad">仍未修好 · {remaining.length} 道</IconLabel></h3>
        <ul>{remaining.map(id => {
          const note = remainingAnalysis(data.rounds, id);
          return <li key={id}><strong>{shortId(id)}</strong><div>
            {note.original ? <HoverCard content={<p>{note.original}</p>}><span tabIndex={0}>{note.problem}</span></HoverCard>
              : <span>复盘未记录</span>}
            {note.direction && <span className="wb-open-next">下一步：{note.direction}</span>}
          </div></li>;
        })}</ul>
      </Card>}
    </div>
  </section>;
}

function remainingAnalysis(rounds: WorkbenchRound[], id: string) {
  const questionNumber = shortId(id).match(/^Q(\d+)$/)?.[1];
  if (!questionNumber) return {};
  const reviews = [...rounds].reverse().map(round => round.analysis);
  const reason = reviews.find(review => review?.boundaries?.[id]?.reason)?.boundaries?.[id]?.reason;
  const savedNote = reviews.flatMap(review => review?.actions ?? [])
    .filter(action => action.action === "engineering" && typeof action.reason === "string")
    .flatMap(action => action.reason!.split(/(?:CSV-|Q)(?=\d{1,3}(?:[：:]|\s|的))/))
    .find(part => new RegExp(`^${questionNumber}(?:[：:]|\\s|的).+建议`).test(part));
  const direction = savedNote?.split("建议").at(-1)?.split(/[。；]/)[0]?.split("，或").at(-1)?.replace(/，属.+$/, "").trim();
  const rank = reason?.match(/重排第\s*(\d+)\s*位/)?.[1];
  const problem = rank ? `证据排第 ${rank} 位，没交给模型`
    : reason?.includes("重排记录里无此证据") ? "重排未保留关键证据"
    : reason?.includes("候选池和 Final 均缺少") ? "候选池没找到关键证据" : "查看保存的根因";
  return { problem, direction, original: reason };
}

function OverviewRoute({ data, published, onRoute }: { data: WorkbenchData; published?: Run; onRoute: (stage: RouteStage) => void }) {
  const { baseline, rounds, d, dParent, tuningKey } = data;
  const completeRounds = rounds.filter(round => round.candidates.some(run => run.complete));
  const composition = dComposition(data);
  const merged = composition?.merged.map(item => item.replace(" 实测过的 ", " 的 ")) ?? [];
  const prompt = tuningKey === "prompt_strategy" && pipelineValue(d?.changes?.prompt_strategy, tuningKey);
  const tuning = prompt ? `Prompt ${prompt}` : composition?.tuning;
  const sources = [dParent && shortName(dParent), ...merged, tuning].filter(Boolean);
  if (!completeRounds.length && !d?.complete) return null;
  const node = (label: string, icon: IconName, detail?: ReactNode, score?: string, target?: RouteStage) => {
    const content = <><strong><IconLabel name={icon}>{label}</IconLabel></strong>{score && <b>{score}</b>}{detail && <span className="wb-route-note">{detail}</span>}</>;
    return target == null ? <div className="ui-card wb-route-node wb-route-start">{content}</div>
      : <button type="button" className="ui-card wb-route-node" onClick={() => onRoute(target)}>{content}</button>;
  };
  return <section className="wb-overview-section" aria-labelledby="wb-route-title">
    <h2 id="wb-route-title"><IconLabel name="rounds">怎么找到这个方案</IconLabel></h2>
    <ol className="wb-route-nodes">
      {scoreText(baseline) && <li>{node("Baseline", "baseline", undefined, scoreText(baseline))}</li>}
      {completeRounds.map(round => {
        const tested = round.candidates.filter(run => run.complete);
        const qualified = tested.filter(run => run.qualified);
        const winner = round.winner;
        const retained = winner && winner.round < round.round;
        return <li key={round.round}>{node(`Round ${round.round}`, "rounds", <>
          <span>{tested.length} 个方案{tested.every(run => run.qualified != null) && ` · ${qualified.length} 个合格`}</span>
          {winner && <span>{retained && qualified.length === 1 && `${shortName(qualified[0])} 合格 · `}{retained ? "沿用" : "采用"} {shortName(winner)}</span>}
        </>, winner && scoreText(winner), round.round)}</li>;
      })}
      {d?.complete && <li>{node("Candidate D", "candidate", sources.length > 0 && <span className="wb-route-composition">{sources.map((source, index) =>
        <span key={source}>{index > 0 && "+ "}{source}{index < sources.length - 1 ? " " : ""}</span>)}</span>, scoreText(d), "D")}</li>}
      {published && <li>{node("已发布", "release", "线上运行 · 可回滚到 Baseline", undefined, published.letter === "D" ? "D" : published.round)}</li>}
    </ol>
  </section>;
}

function RepairMatrix({ data, ids, byQuestion }: { data: WorkbenchData; ids: string[]; byQuestion: Map<string, BadCaseDiagnosis> }) {
  const { baseline, rounds, d } = data;
  const columns: { label: string; run: Run; detail?: string }[] = [
    { label: "Baseline", run: baseline },
    ...rounds.flatMap(({ round, winner }) => winner?.complete && (winner === baseline || Array.isArray(winner.passed))
      ? [{ label: `Round ${round}`, run: winner, detail: `${winner.round < round ? "沿用 " : ""}${shortName(winner)}` }] : []),
    ...(d?.complete && Array.isArray(d.passed) ? [{ label: "Candidate D", run: d }] : []),
  ];
  if (columns.length < 2) return null;
  const awarded = columns.map(({ run }) => new Set(run.passed));
  const heading = `${ids.length} 道 Bad Case 的修复进度`;
  return <Card className="wb-matrix" aria-label={heading}>
    <h2><IconLabel name="fixed">{heading}</IconLabel></h2>
    <table>
      <thead><tr><th scope="col">题号</th>{columns.map(({ label, detail }) => <th key={label} scope="col"><span>{label}</span>{detail && <small>{detail}</small>}</th>)}</tr></thead>
      <tbody>{ids.map(id => <tr key={id}>
        <th scope="row" title={byQuestion.get(id)?.result?.question}>{shortId(id)}</th>
        {awarded.map((set, index) => <td key={columns[index].label} className={set.has(id) ? "is-correct" : "is-wrong"}><ResultIcon result={set.has(id) ? "correct" : "incorrect"} /></td>)}
      </tr>)}</tbody>
    </table>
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
