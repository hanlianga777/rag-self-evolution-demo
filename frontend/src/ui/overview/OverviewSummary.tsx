import { Icon, IconLabel } from "../icons";
import { HoverCard } from "../HoverCard";
import { Card, StatTransition, StatusBadge, type StatusKind } from "../Primitives";

/**
 * 概览 →「优化成果」首屏。
 * - 主成果：答对 from → to（最大字号），下方三枚事实：修好 N、新增 Bad Case 0、Hard Gate x/y；
 * - 次要指标：P99、P50、安全拒答率、评测预算；
 * - 一条真实状态：Candidate D 推荐待发布 ｜ 当前线上：Baseline（初始配置）（状态由调用方从同一份线上版本数据算出，不写死）；
 * - 流程条：6 步，每步只写一个事实；悬停看补充；点击跳转。
 */
export type FlowStep = { label: string; fact: string; tips?: string[]; onClick?: () => void };
export type Pair = { from: number | null; to: number | null };
export type EvaluationBudget = { used: number; max?: number | null };
export const evaluationBudgetText = ({ used, max }: EvaluationBudget) =>
  Number.isFinite(max) ? `${used}/${max} 次` : `已用 ${used} 次`;

export function OverviewSummary({ correct, total, fixedCount, newBadCount, gates, p99, p50, safeRefusal, budget, status, flow, primaryAction, destination }: {
  correct: Pair; total: number; fixedCount: number | null; newBadCount: number | null; gates: { passed: number; total: number } | null;
  p99: Pair; p50: Pair; safeRefusal: Pair; budget: EvaluationBudget | null;
  status: { kind?: StatusKind; candidate: string; online?: string };
  flow: FlowStep[];
  destination?: string;
  primaryAction?: { label: string; onClick: () => void };
}) {
  return <div className="ui-ov">
    <Card variant="focus" className="ui-ov-hero" aria-label="优化成果">
      <div className="ui-ov-main">
        <span className="ui-ov-label"><IconLabel name="correct">答对题数{destination && `（Baseline → ${destination}）`}</IconLabel></span>
        <div className="ui-ov-big"><StatTransition from={correct.from} to={correct.to} unit={total > 0 ? `/${total}` : undefined} animate /></div>
        <div className="ui-ov-facts">
          <span className="ui-ov-fact"><Icon name="fixed" size={14} />修好 <b className="ui-num">{fixedCount ?? "—"}</b></span>
          <span className="ui-ov-fact"><Icon name="bad" size={14} />新增 Bad Case <b className="ui-num">{newBadCount ?? "—"}</b></span>
          <span className="ui-ov-fact"><Icon name="gate" size={14} />Hard Gate <b className="ui-num">{gates ? `${gates.passed} / ${gates.total}` : "—"}</b></span>
        </div>
        <div className="ui-ov-status">
          <span className="ui-ov-status-item">{status.kind && <StatusBadge kind={status.kind} />} {status.candidate}</span>
          {status.online && <><span className="ui-ov-divider" aria-hidden="true" />
          <span className="ui-ov-status-item"><Icon name="release" size={14} />当前线上：{status.online}</span></>}
          {primaryAction && <button type="button" className="primary ui-ov-action" onClick={primaryAction.onClick}><Icon name="release" size={15} />{primaryAction.label}</button>}
        </div>
      </div>
      <dl className="ui-ov-side">
        <div><dt><IconLabel name="p50">回答耗时 P50</IconLabel></dt><dd><StatTransition from={p50.from} to={p50.to} unit=" 秒" better="lower" digits={1} /></dd></div>
        <div><dt><IconLabel name="p99">回答耗时 P99</IconLabel></dt><dd><StatTransition from={p99.from} to={p99.to} unit=" 秒" better="lower" digits={1} /></dd></div>
        <div><dt><IconLabel name="refusal">安全拒答率</IconLabel></dt><dd><StatTransition from={safeRefusal.from} to={safeRefusal.to} unit="%" className="ui-ov-percent" /></dd></div>
        {budget && <div><dt><IconLabel name="budget">评测预算</IconLabel></dt><dd className="ui-num">{evaluationBudgetText(budget)}</dd></div>}
      </dl>
    </Card>


    <nav className="ui-ov-flow" aria-label="从知识到线上改善">
      {flow.map((step, index) => {
        const inner = <button type="button" className="ui-ov-step" onClick={step.onClick}>
          <span className="ui-ov-step-no ui-num" aria-hidden="true">{index + 1}</span>
          <span className="ui-ov-step-text"><strong>{step.label}</strong><small title={step.fact}>{step.fact}</small></span>
        </button>;
        return <div className="ui-ov-step-wrap" key={step.label}>
          {step.tips?.length ? <HoverCard content={<div>{step.tips.map(tip => <div key={tip}>{tip}</div>)}</div>}>{inner}</HoverCard> : inner}
        </div>;
      })}
    </nav>
  </div>;
}

/** Agent 工作台顶部的紧凑统计，替换原来六张同样的绿色"已完成"卡。 */
export function AgentStats({ rounds, candidates, budget, status }: { rounds: number; candidates: number; budget: EvaluationBudget | null; status: { kind?: StatusKind; text: string } }) {
  return <dl className="ui-agent-stats">
    <div><dt><IconLabel name="rounds">轮次</IconLabel></dt><dd className="ui-num">{rounds}</dd></div>
    <div><dt><IconLabel name="candidate">Candidate</IconLabel></dt><dd className="ui-num">{candidates}</dd></div>
    <div><dt><IconLabel name="budget">评测预算</IconLabel></dt><dd className="ui-num">{budget ? <>{budget.used}<span> / {budget.max}</span></> : "—"}</dd></div>
    <div className="wide"><dt><IconLabel name="status">当前状态</IconLabel></dt><dd>{status.kind && <StatusBadge kind={status.kind} />} <span className="ui-agent-status-text">{status.text}</span></dd></div>
  </dl>;
}
