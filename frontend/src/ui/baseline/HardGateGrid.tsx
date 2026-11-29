import { Icon, IconLabel, type IconName } from "../icons";
import { HoverCard } from "../HoverCard";

export type GateItem = {
  label: string;
  description: string;
  actual: string;
  requirement: string;
  status: "PASS" | "FAIL" | "unknown";
  ratio: number | null;
  threshold: number | null;
  margin: string | null;
  marginUnit: string;
  tight: boolean;
  onSelect: () => void;
};
export type GateGroup = { name: string; icon: IconName; items: GateItem[] };

export function HardGateGrid({ summary, groups }: { summary: string; groups: GateGroup[] }) {
  if (!groups.some(group => group.items.length)) return <p className="baseline-empty">暂无保存的 Hard Gate 结果。</p>;
  return <div className="baseline-gate-grid" aria-label="Hard Gate 结果">
    <p className="baseline-gate-summary">{summary}</p>
    {groups.filter(group => group.items.length).map(group => <section key={group.name} className="baseline-gate-group" aria-label={group.name}>
      <h2><IconLabel name={group.icon}>{group.name}</IconLabel></h2>
      <div className="baseline-gate-cards">
        {group.items.map(item => <article key={item.label} className={`baseline-card gate-row ui-card-clickable${item.tight ? " is-tight" : ""}`} data-status={item.status}
          onClick={event => { if (!(event.target as Element).closest("button,.ui-hover-trigger")) item.onSelect(); }}>
          <div className="ui-hg-name">
            <button type="button" className="text-button gate-detail-button" onClick={item.onSelect}
              aria-label={`${group.name} · ${item.label}，查看详情`}><IconLabel name="gate">{item.label}</IconLabel></button>
            <HoverCard content={item.description}><span className="term-info" tabIndex={0} aria-label={`${item.label}说明`}><Icon name="info" size={14} /></span></HoverCard>
            <span className="gate-status" role="img" aria-label={item.status === "PASS" ? "通过" : item.status === "FAIL" ? "未通过" : "未判定"}>
              {item.status === "PASS" ? <Icon name="correct" className="gate-pass" />
                : item.status === "FAIL" ? <Icon name="incorrect" className="gate-fail" /> : <Icon name="unchanged" />}
            </span>
          </div>
          <strong className="gate-value num ui-num">{item.actual}</strong>
          <div className="gate-requirement">
            <span className="num">门槛 {item.requirement}</span>
            {item.tight ? <span className="gate-margin gate-tight">压线</span>
              : item.margin != null && <span className="gate-margin num ui-num" title={`距门槛 ${item.margin}${item.marginUnit}`}>{item.margin}</span>}
          </div>
          {(item.ratio != null || item.threshold != null) && <div className="baseline-gate-track" aria-hidden="true">
            {item.threshold != null && <i className="gate-threshold" style={{ left: `${item.threshold * 100}%` }} />}
            {item.ratio != null && <i className="gate-actual" style={{ left: `${item.ratio * 100}%` }} />}
          </div>}
        </article>)}
      </div>
    </section>)}
  </div>;
}
