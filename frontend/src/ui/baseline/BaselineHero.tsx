import { IconLabel } from "../icons";
import { CountUp } from "../CountUp";

export function BaselineHero({ gates, correct, total, badCount, layers, p50, p99 }: {
  gates: { passed: number; total: number }; correct: number; total: number; badCount: number;
  layers: { label: string; count: number }[]; p50?: number | null; p99?: number | null;
}) {
  const seconds = (value: number | null | undefined) => typeof value === "number" && Number.isFinite(value) ? value.toFixed(1) : "—";
  const singleLayer = badCount > 0 && layers.length === 1 && layers[0].count === badCount && layers[0].label !== "待确认";
  return <section className="baseline-card baseline-kpis" aria-label="Baseline 报告摘要">
    <div className="baseline-kpi">
      <IconLabel name="correct">答对</IconLabel>
      <strong className="ui-num"><CountUp value={correct} />/{total}</strong>
    </div>
    <div className="baseline-kpi">
      <IconLabel name="gate">Hard Gate</IconLabel>
      <strong className="ui-num">{gates.passed}/{gates.total}</strong>
    </div>
    <div className="baseline-kpi">
      <IconLabel name="bad">Bad Case</IconLabel>
      <strong className="ui-num">{badCount} 道{singleLayer && <small> · 全在{layers[0].label}</small>}</strong>
    </div>
    <div className="baseline-kpi">
      <IconLabel name="p50">回答耗时 P50 / P99</IconLabel>
      <strong className="ui-num">{seconds(p50)} / {seconds(p99)} 秒</strong>
    </div>
  </section>;
}
