import { IconLabel } from "../icons";
import { CountUp } from "../CountUp";
import type { CSSProperties } from "react";
import { fmtCount, fmtPercent } from "../../presentation/format";

export type Stage = { label: string; seconds: number; share?: number };
const colors = ["var(--ui-accent)", "var(--ui-chart-neutral)", "#a1a1a6", "#e5e5ea", "#c7c7cc", "#b0b0b6"];

export function BaselineHero({ gates, correct, total, badCount, layers, thinking, p50, p99, stages }: {
  gates: { passed: number; total: number }; correct: number; total: number; badCount: number;
  layers: { label: string; count: number }[]; thinking?: string; p50?: number | null; p99?: number | null; stages: Stage[];
}) {
  const sum = stages.reduce((acc, item) => acc + item.seconds, 0);
  const sorted = [...stages].sort((a, b) => b.seconds - a.seconds);
  const pctOf = (item: Stage) => item.share ?? (sum > 0 ? item.seconds / sum * 100 : 0);
  const seconds = (value: number | null | undefined) => value != null ? value.toFixed(1) : "—";
  return <section className="baseline-card ui-bl" aria-label="Baseline 报告摘要">
    <div className="ui-bl-grid">
      <div className="ui-bl-cell"><IconLabel name="correct">答对</IconLabel><strong className="ui-num"><CountUp value={correct} />/{total}</strong></div>
      <div className="ui-bl-cell"><IconLabel name="gate">Hard Gate</IconLabel><strong className="ui-num">{fmtCount(gates.passed, gates.total)}</strong></div>
      <div className="ui-bl-cell"><IconLabel name="bad">Bad Case</IconLabel><strong className="ui-num"><CountUp value={badCount} /> 道
        {badCount > 0 && layers.length === 1 && layers[0].count === badCount && layers[0].label !== "待确认" && ` · 全在${layers[0].label}`}
      </strong></div>
      <div className="ui-bl-cell"><IconLabel name="p50">回答耗时 P50 / P99</IconLabel><strong className="ui-num">{seconds(p50)} / {seconds(p99)} 秒</strong></div>
    </div>
    {stages.length > 0 ? <div className="ui-bl-time">
      <div className="ui-bl-time-head"><h2><IconLabel name="p50">一次回答的耗时花在哪里</IconLabel></h2>{thinking && <small>Thinking {thinking}</small>}</div>
      <div className="ui-bl-bar ui-chart-bar" role="img" aria-label={sorted.map(item => `${item.label} ${fmtPercent(pctOf(item) / 100)}`).join("，")}>
        {sorted.map((item, index) => <i key={item.label} style={{ flexGrow: pctOf(item), background: colors[index % colors.length] }} />)}
      </div>
      <div className="ui-bl-legend">{sorted.map((item, index) => <span key={item.label} style={{ "--stage-color": colors[index % colors.length] } as CSSProperties}>
        <i aria-hidden="true" />{item.label} <b className="ui-num">{pctOf(item).toFixed(1)}%</b>
      </span>)}</div>
    </div> : <p className="baseline-empty">暂无保存的分段耗时。</p>}
  </section>;
}
