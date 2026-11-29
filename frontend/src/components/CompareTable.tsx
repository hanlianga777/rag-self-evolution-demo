import { StatusBadge, type StatusKind } from "../ui/Primitives";
import { presentationText } from "../display";

export type CompareRow = { label: string; values: (number | string | null)[]; better?: "higher" | "lower"; unit?: string; digits?: number; primary?: boolean };

export function CompareTable({ columns, rows, highlight = [] }: { columns: { name: string; status?: StatusKind; statusNote?: string }[]; rows: CompareRow[]; highlight?: number[] }) {
  const primary = rows.filter(row => row.primary !== false);
  const secondary = rows.filter(row => row.primary === false && !primary.some(item=>item.label===row.label) && row.values.some(value=>value!=null && !/^(?:—|未知|未采集|待运行|待完成|未判定)(?:\s*\/.*)?$/.test(String(value))));
  const render = (row: CompareRow) => {
    const nums = row.values.map(v => typeof v === "number" ? v : null);
    const known = nums.filter((v): v is number => v !== null);
    const best = row.better && known.length > 1 ? (row.better === "higher" ? Math.max(...known) : Math.min(...known)) : null;
    return <tr key={row.label}>
      <th scope="row">{row.label}</th>
      {row.values.map((value, index) => {
        const text = value === null || value === undefined ? "—" : typeof value === "number" ? `${row.digits != null ? row.unit === "%" ? Number(value.toFixed(row.digits)) : value.toFixed(row.digits) : value}${row.unit ?? ""}` : presentationText(value);
        const isBest = best !== null && nums[index] === best && known.filter(v => v === best).length < known.length;
        return <td key={index} className={`ui-num${highlight.includes(index) ? " hl" : ""}${isBest ? " best" : ""}`}>{text}</td>;
      })}
    </tr>;
  };
  return <div className="ui-ct">
    <table style={{tableLayout:"fixed"}}><colgroup><col style={{width:"22%"}}/>{columns.map(column=><col key={column.name} style={{width:`${78/columns.length}%`}}/>)}</colgroup>
      <thead><tr><th />{columns.map((column, index) => <th key={column.name} className={highlight.includes(index) ? "hl" : ""}><span className="ui-ct-name">{column.name}</span>{column.status && <StatusBadge kind={column.status} />}{column.statusNote && <span>{column.statusNote}</span>}</th>)}</tr></thead>
      <tbody>{primary.map(render)}{secondary.map(render)}</tbody>
    </table>
  </div>;
}
