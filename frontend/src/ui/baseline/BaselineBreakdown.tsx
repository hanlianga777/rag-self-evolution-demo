import { IconLabel } from "../icons";
import type { ReactNode } from "react";
import { retrievalReasons } from "./evidenceRanks";

export type CategoryScore = { label: string; correct: number; total: number };
export type BaselineBadCase = { id: string; question?: string; layer: string; code?: string };

export function BaselineBreakdown({ categories, badCases, usage, onDiagnose, onOpen }: {
  categories: CategoryScore[];
  badCases: BaselineBadCase[];
  usage?: ReactNode;
  onDiagnose?: () => void;
  onOpen?: (id: string) => void;
}) {
  const segments = retrievalReasons.map(reason => ({
    ...reason, count: badCases.filter(item => item.code === reason.code).length,
  }));
  const other = badCases.length - segments.reduce((sum, item) => sum + item.count, 0);
  return <>
    <div className="ui-blb">
      <section className="baseline-card" aria-label="按题型看答对">
        <h2><IconLabel name="correct">按题型看答对</IconLabel></h2>
        <ul className="ui-blb-cats">
          {categories.map(item => {
            const share = item.total ? item.correct / item.total : 0;
            return <li key={item.label}>
              <span className="ui-blb-cat">{item.label}</span>
              <span className="ui-blb-bar" aria-hidden="true"><i className={share < 0.7 ? "low" : ""} style={{ width: `${share * 100}%` }} /></span>
              <span className="ui-blb-val">{item.correct} / {item.total}</span>
            </li>;
          })}
        </ul>
      </section>
      {usage}
    </div>
    {badCases.length > 0 && <section className="baseline-card" aria-label="Bad Case">
      <header className="baseline-card-head"><h2><IconLabel name="bad">{badCases.length} 道 Bad Case</IconLabel></h2>
        {onDiagnose && <button type="button" className="text-button" onClick={onDiagnose}>查看诊断</button>}
      </header>
      <div className="baseline-bad-summary">
        <div className="baseline-bad-bar">{[...segments, { code: "other", label: "其余根因", count: other }].filter(item => item.count > 0).map(item =>
          <span key={item.code} className={item.code} style={{ width: `${item.count / badCases.length * 100}%` }} title={`${item.label} ${item.count}`}>
            {item.label} {item.count}
          </span>)}</div>
        <ul className="ui-blb-bads" aria-label="错题题号">
          {badCases.map(item => <li key={item.id}>
            <button type="button" onClick={() => onOpen?.(item.id)} disabled={!onOpen} title={[item.question, item.layer].filter(Boolean).join(" · ")}
              aria-label={`查看 ${item.id} 的诊断`}>{item.id}</button>
          </li>)}
        </ul>
      </div>
    </section>}
  </>;
}
