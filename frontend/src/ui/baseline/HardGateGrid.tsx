import { Icon, IconLabel } from "../icons";
import { HoverCard } from "../HoverCard";

export type GateItem = {
  label: string;
  description?: string;
  actual: string;
  requirement: string;
  status: "PASS" | "FAIL" | "unknown";
  ratio?: number | null;
  threshold?: number | null;
  tight?: boolean;
  onSelect?: () => void;
};
export type GateGroup = { name: string; items: GateItem[] };

export function HardGateGrid({ summary, groups }: { summary?: string; groups: GateGroup[] }) {
  const items = groups.flatMap(group => group.items);
  if (!items.length) return <p className="baseline-empty">暂无保存的 Hard Gate 结果。</p>;
  const passed = items.filter(item => item.status === "PASS").length;
  return <div className="baseline-gate-grid">
    <section className="baseline-highlight baseline-gate-summary">
      <strong><IconLabel name="gate">{passed} / {items.length} 通过</IconLabel></strong>
      <span>{summary}</span>
    </section>
    <div className="baseline-card baseline-gate-table">
      <table aria-label="Hard Gate 结果">
        <colgroup><col className="gate-metric"/><col/><col className="gate-value"/><col className="gate-value"/><col className="gate-state"/></colgroup>
        <thead><tr><th>指标</th><th>实际值与门槛（竖线）</th><th>实际</th><th>要求</th><th>状态</th></tr></thead>
        {groups.filter(group => group.items.length).map(group => <tbody key={group.name} aria-label={group.name}>
          <tr className="gate-group"><th colSpan={5}>{group.name}</th></tr>
          {group.items.map(item => <tr key={item.label} className="gate-row clickable" data-status={item.status}
            onClick={event => { if (!(event.target as Element).closest("button,.ui-hover-trigger")) item.onSelect?.(); }}>
            <td><div className="ui-hg-name">
              <button type="button" className="text-button gate-detail-button" onClick={item.onSelect} title={item.label}
                aria-label={`${group.name} · ${item.label}，查看详情`}><Icon name="gate" />{item.label}</button>
              {item.description && <HoverCard content={item.description}><span className="term-info" tabIndex={0} aria-label={`${item.label}说明`}>i</span></HoverCard>}
            </div></td>
            <td><div className="ui-hg-bar" aria-hidden="true">
              {item.ratio != null && <i className={`ui-chart-bar${item.tight ? " tight" : ""}`} style={{ width: `${item.ratio * 100}%` }} />}
              {item.threshold != null && <b style={{ left: `${item.threshold * 100}%` }} />}
            </div></td>
            <td className="num"><strong>{item.actual}</strong></td>
            <td className="num muted">{item.requirement}</td>
            <td><div className="gate-status" aria-label={item.status === "PASS" ? "通过" : item.status === "FAIL" ? "未通过" : "未判定"}>
              {item.tight ? <HoverCard content="余量很小，后续 Candidate 容易在这一项失败"><span className="gate-tight" tabIndex={0}>压线</span></HoverCard>
                : item.status === "PASS" ? <Icon name="correct" className="gate-pass" />
                : item.status === "FAIL" ? <Icon name="incorrect" className="gate-fail" /> : "—"}
            </div></td>
          </tr>)}
        </tbody>)}
      </table>
    </div>
  </div>;
}
