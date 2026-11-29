import { fmtCount } from "../../presentation/format";
import { ClampText } from "../ClampText";
import { ChartPlot } from "../ChartPlot";
import { Icon, IconLabel } from "../icons";
import { Card, TagRow } from "../Primitives";
import { configChanges } from "../../components/comparisonData";

export type LedgerEntry = {
  id: string;
  round: number;
  parent_id?: string;
  passed: string[];
  config?: Record<string, unknown>;
  changes?: Record<string, unknown>;
  labels?: { qualified?: boolean; promoted?: boolean; vs_parent?: { fixed?: string[]; broken?: string[] }; vs_baseline?: { fixed?: string[]; broken?: string[] }; vs_winner?: { fixed?: string[]; broken?: string[] } };
};
export type FixedItem = { id: string; question?: string; change?: string; questionLoading?: boolean };

export function firstRepairChanges(ledger: LedgerEntry[], baselineId?: string, baselineConfig?: Record<string, unknown>) {
  const repairs = new Map<string, string | undefined>();
  const configs = new Map(ledger.map(row => [row.id, row.config]));
  for (const row of ledger) {
    const fixed = row.labels?.vs_parent?.fixed ?? row.labels?.vs_baseline?.fixed;
    if (!Array.isArray(fixed)) continue;
    const parent = !row.parent_id || row.parent_id === baselineId ? baselineConfig : configs.get(row.parent_id);
    const changes = configChanges(parent, { ...parent, ...row.changes })
      .sort((left, right) => Number(right.key === "query_rewrite") - Number(left.key === "query_rewrite"));
    const tag = changes.map(({ key, label, before, after }) => {
      const value = row.changes?.[key];
      return value === true || (key === "multi_query" && typeof value === "number" && value > 1) ? label : `${label} ${before}→${after}`;
    }).join(" + ");
    for (const id of fixed) {
      if (!repairs.has(id)) repairs.set(id, tag || undefined);
    }
  }
  return repairs;
}

const candidateLetter = (row: LedgerEntry) => row.id.split("-").at(-1) || row.id;

export function roundAdoptions(ledger: LedgerEntry[]) {
  const rounds = [...new Set(ledger.filter(row => candidateLetter(row) !== "D").map(row => row.round))].sort((a, b) => a - b);
  let winner: LedgerEntry | undefined;
  return rounds.map(round => {
    winner = ledger.filter(row => row.round === round && candidateLetter(row) !== "D" && row.labels?.promoted === true).at(-1) ?? winner;
    return { round, winner };
  });
}

function CandidateChart({ baseline, total, ledger }: { baseline: number | null; total?: number; ledger: LedgerEntry[] }) {
  const entries = ledger.filter(row => typeof row.id === "string" && Number.isInteger(row.round) && Array.isArray(row.passed) && typeof row.labels?.qualified === "boolean");
  if (baseline == null || !entries.length) return <Card variant="secondary" className="ui-ovs-empty">暂无可对照的实验轮次记录。</Card>;
  const adoptions = roundAdoptions(entries);
  const rounds = adoptions.map(({ round }) => round);
  const columns = ["Baseline", ...rounds.map(round => `Round ${round}`)];
  if (entries.some(row => candidateLetter(row) === "D")) columns.push("Candidate D");
  const lane = (column: number) => 100 * (column + 0.5) / columns.length;
  const points = [
    { id: "baseline", column: 0, value: baseline, qualified: undefined, adopted: true, label: "Baseline", dot: "baseline" },
    ...entries.map(row => {
      const letter = candidateLetter(row);
      const d = letter === "D";
      return { id: row.id, column: d ? columns.length - 1 : rounds.indexOf(row.round) + 1, value: row.passed.length,
        qualified: row.labels?.qualified, adopted: row.labels?.promoted === true, label: letter, dot: d ? "d" : "" };
    }),
  ];
  const min = Math.min(...points.map(point => point.value));
  const max = Math.max(...points.map(point => point.value));
  const step = Math.max(1, Math.ceil((max - min) / 3));
  const low = Math.floor(min / step) * step;
  const high = Math.max(low + 2 * step, Math.ceil(max / step) * step);
  const ticks = Array.from({ length: 1 + (high - low) / step }, (_, i) => low + i * step);
  const y = (value: number) => 100 * (high + step / 2 - value) / (high - low + step);
  const positioned = points.map(point => {
    const peers = points.filter(peer => peer.column === point.column && peer.value === point.value);
    const adoption = adoptions[point.column - 1];
    const carryAtThisScore = adoption && !peers.some(peer => peer.adopted) && point.value === (adoption.winner?.passed.length ?? baseline);
    const separation = Math.min(5, 60 / columns.length / peers.length);
    const offset = carryAtThisScore ? (peers.indexOf(point) + 1) * separation : (peers.indexOf(point) - (peers.length - 1) / 2) * separation;
    return { ...point, x: lane(point.column) + offset, y: y(point.value) };
  });
  const chartPoints = positioned.map(point => {
    const label = point.dot ? columns[point.column] : `R${rounds[point.column - 1]}-${point.label}`;
    const qualification = point.qualified == null ? "" : point.qualified ? " · 合格" : " · 不合格";
    return { ...point, text: `${label} · ${fmtCount(point.value, total)}${qualification}` };
  });
  const retained: { x: number; y: number }[] = [];
  const adopted = [positioned[0], ...adoptions.map(({ winner }, index) => {
    const column = index + 1;
    const point = positioned.find(item => item.id === winner?.id && item.column === column);
    if (point) return point;
    const carry = { x: lane(column), y: y(winner?.passed.length ?? baseline) };
    retained.push(carry);
    return carry;
  }), ...positioned.filter(point => point.dot === "d" && point.adopted)]
    .map(point => `${point.x},${point.y}`).join(" ");
  return <figure className="ui-ovs-chart" aria-label="Candidate 答对题数">
    <div className="ui-ovs-chart-scroll">
      <div className="ui-ovs-axes" style={{ minWidth: columns.length * 67 }}>
        <div className="ui-ovs-y">{ticks.map(tick => <span key={tick} style={{ top: `${y(tick)}%` }}>{tick}</span>)}</div>
        <ChartPlot className="ui-ovs-plot" points={chartPoints}>
          {ticks.map(tick => <i key={tick} className="ui-ovs-gridline" style={{ top: `${y(tick)}%` }} />)}
          {adopted.includes(" ") && <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline className="ui-chart-line" points={adopted} fill="none" vectorEffect="non-scaling-stroke" /></svg>}
          {retained.map(point => <i key={point.x} className="ui-ovs-retained" style={{ left: `${point.x}%`, top: `${point.y}%` }} aria-hidden="true" />)}
          {chartPoints.map(point => <span key={point.id} role="img" aria-label={point.text}
            className={`ui-ovs-point ${point.dot} ${point.qualified ? "qualified" : ""}`}
            style={{ left: `${point.x}%`, top: `${point.y}%` }}><i />{point.column ? point.label : ""}</span>)}
        </ChartPlot>
        <div className="ui-ovs-x">{columns.map((label, index) => <span key={label} style={{ left: `${lane(index)}%` }}>{label}</span>)}</div>
      </div>
    </div>
    <figcaption><span><i className="line" />每轮当前最优</span><span><i className="filled" />合格</span><span><i />不合格</span></figcaption>
  </figure>;
}

export function OverviewStory({ baseline, total, ledger, fixed, remaining, onOpenFixed, onOpenRoute }: {
  baseline: number | null; total?: number; ledger: LedgerEntry[]; fixed: FixedItem[]; remaining?: string[] | null;
  onOpenFixed: (id: string) => void; onOpenRoute: () => void;
}) {
  return <div className="ui-ovs">
    <Card className="ui-ovs-card" aria-label="每一轮试了什么、采用了什么">
      <header><h3><IconLabel name="rounds">每一轮试了什么、采用了什么</IconLabel></h3><button type="button" className="text-button" onClick={onOpenRoute}>查看进化路线</button></header>
      <CandidateChart baseline={baseline} total={total} ledger={ledger} />
    </Card>
    <Card className="ui-ovs-card" aria-label="修好的题目">
      <header><h3><IconLabel name="fixed">修好的题目</IconLabel></h3>{remaining != null && <span className="ui-ovs-remaining">仍未修好{remaining.length ? remaining.map(id =>
        <button type="button" className="ui-tag" key={id} onClick={() => onOpenFixed(id)}>{id}</button>) : " · 无"}</span>}</header>
      {fixed.length ? <ul className="ui-ovs-fixed">{fixed.map(item => <li key={item.id}>
        <button type="button" onClick={() => onOpenFixed(item.id)} aria-label={`查看 ${item.id} 的 Before/After`}>
          <strong>{item.id}</strong>
          {item.questionLoading ? <span className="loading-line" role="status" aria-label="正在读取题目" /> :
            <ClampText className="ui-ovs-fixed-q" text={item.question || "题干未记录"} lines={1} hoverOnly />}
          <TagRow tags={[item.change || "改动未记录"]} className="ui-ovs-fixed-change" />
          <Icon name="go" size={14} className="ui-ovs-go" />
        </button>
      </li>)}</ul> : <Card variant="secondary" className="ui-ovs-empty">暂无已修好的题目记录。</Card>}
    </Card>
  </div>;
}
