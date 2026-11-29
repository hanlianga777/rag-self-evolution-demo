import type { CSSProperties } from "react";
import { displayText } from "../../display";
import { helpText } from "../../helpText";
import { ChartPlot } from "../ChartPlot";
import { HoverCard } from "../HoverCard";
import { Icon, IconLabel } from "../icons";

type BaselineQuestion = { id: string; label: string; question: string; verdict: "PASS" | "FAIL" };
type CategoryScore = { label: string; correct: number; total: number; questions: BaselineQuestion[] };
type TimingStage = { stage: string; label: string; total_ms: number; share_percent?: number };

export function BaselineBreakdown({ categories, onOpen }: { categories: CategoryScore[]; onOpen: (id: string) => void }) {
  return <section className="baseline-card baseline-question-matrix" aria-label="逐题结果">
    <header className="baseline-card-head">
      <h2><IconLabel name="checks">逐题结果</IconLabel></h2>
      <div className="baseline-question-legend">
        <span><i className="is-correct" aria-hidden="true" />答对</span>
        <span><i className="is-incorrect" aria-hidden="true" />答错</span>
      </div>
    </header>
    <div className="baseline-question-groups">
      {categories.map(category => <section key={category.label} className="baseline-question-group">
        <h3>{category.label} <strong className="ui-num">{category.correct}/{category.total}</strong></h3>
        <div className="baseline-question-cells" style={{ "--question-columns": Math.min(10, Math.max(1, Math.ceil(category.total / 2))) } as CSSProperties}>
          {category.questions.map(item => <HoverCard key={item.id} content={<><strong>{item.label}</strong><p>{item.question}</p></>}>
            <button type="button" className="baseline-question ui-question-dot ui-num" data-verdict={item.verdict}
              aria-label={`${item.label} · ${item.verdict === "PASS" ? "答对" : "答错"} · ${item.question}`} onClick={() => onOpen(item.id)}>
              {item.verdict === "FAIL" ? item.label : null}
            </button>
          </HoverCard>)}
        </div>
      </section>)}
    </div>
  </section>;
}

export function BaselineRetrieval({ recall, precision, mrr, ttft }: { recall?: number; precision?: number; mrr?: number; ttft?: number }) {
  const metrics = [
    { label: "Recall@K", value: recall, unit: "%", digits: 1, note: `${helpText.recall} 按可评估的正向与消融题逐题取平均。` },
    { label: "Precision@K", value: precision, unit: "%", digits: 1, note: `${helpText.precision} 按可评估的正向与消融题逐题取平均。` },
    { label: "MRR", value: mrr, unit: "", digits: 3, note: `${helpText.mrr} 未命中记 0，按可评估的正向与消融题逐题取平均。` },
    { label: "TTFT", value: ttft, unit: " 秒", digits: 2, note: "已记录回答请求的首个 Token 等待时间中位数。" },
  ].filter(metric => Number.isFinite(metric.value));
  if (!metrics.length) return null;
  return <section className="baseline-card" aria-label="检索质量">
    <h2><IconLabel name="search">检索质量</IconLabel></h2>
    <dl className="baseline-retrieval-values">
      {metrics.map(({ label, value, unit, digits, note }) => <div key={label}>
        <dt>{label}<HoverCard content={note}><span className="term-info" tabIndex={0} aria-label={`${label}说明`}><Icon name="info" size={14} /></span></HoverCard></dt>
        <dd className="ui-num">{value?.toFixed(digits)}{unit}</dd>
      </div>)}
    </dl>
  </section>;
}

const stageGrays = ["#D2D2D7", "#E5E5EA", "#EFEFF2"];

export function BaselineTiming({ stages = [] }: { stages?: TimingStage[] }) {
  const recorded = stages.filter(item => item.stage !== "judge" && Number.isFinite(item.total_ms) && item.total_ms > 0)
    .sort((a, b) => b.total_ms - a.total_ms);
  const total = recorded.reduce((sum, item) => sum + item.total_ms, 0);
  if (!total) return null;
  let gray = 0;
  const shareLabel = (share: number) => share > 0 && share < 0.1 ? "<0.1%" : `${share.toFixed(1)}%`;
  const breakdown = recorded.map(item => ({
    ...item,
    label: displayText(item.label),
    share: item.share_percent ?? item.total_ms / total * 100,
    color: item.stage === "generation" ? "var(--ui-accent)" : stageGrays[gray++ % stageGrays.length],
  }));
  const small = breakdown.filter(item => item.share < 1);
  const segments = [
    ...breakdown.filter(item => item.share >= 1).map(item => ({...item, detail: ""})),
    ...(small.length ? [{
      stage: "other-small", label: `其他 ${small.length} 个阶段`, color: stageGrays[2],
      share: small.reduce((sum, item) => sum + item.share, 0),
      detail: small.map(item => `${item.label} · ${shareLabel(item.share)}`).join("\n"),
    }] : []),
  ];
  const totalShare = segments.reduce((sum, item) => sum + item.share, 0);
  let end = 0;
  const points = segments.map(item => {
    const start = end;
    end += totalShare > 0 ? item.share / totalShare * 100 : 0;
    return { x: (start + end) / 2, y: 50, range: [start, end] as [number, number],
      text: [`${item.label} ${shareLabel(item.share)}`, item.detail].filter(Boolean).join("\n") };
  });
  return <section className="baseline-card baseline-timing">
    <h2><IconLabel name="p50">回答耗时去向</IconLabel></h2>
    <ChartPlot className="baseline-timing-plot" points={points}>
      <div className="baseline-timing-bar ui-chart-bar" role="img" aria-label={segments.map(item => `${item.label} ${shareLabel(item.share)}`).join("，")}>
        {segments.map(item => <i key={item.stage} className={item.stage} style={{ flexGrow: item.share, background: item.color }} />)}
      </div>
    </ChartPlot>
    <ul className="baseline-timing-legend">
      {segments.map(item => <li key={item.stage}>
        <i aria-hidden="true" style={{ background: item.color }} />
        {item.detail ? <HoverCard content={<div className="baseline-timing-tooltip">{item.detail}</div>}>
          <span tabIndex={0}>{item.label} · <strong className="ui-num">{shareLabel(item.share)}</strong></span>
        </HoverCard> : <><span>{item.label}</span><strong className="ui-num">{shareLabel(item.share)}</strong></>}
      </li>)}
    </ul>
  </section>;
}
