import { configChanges } from "../../components/comparisonData";

export type LedgerEntry = {
  id: string;
  round: number;
  parent_id?: string;
  passed: string[];
  config?: Record<string, unknown>;
  changes?: Record<string, unknown>;
  labels?: { qualified?: boolean; promoted?: boolean; safety_regression?: boolean; vs_parent?: { fixed?: string[]; broken?: string[] }; vs_baseline?: { fixed?: string[]; broken?: string[] }; vs_winner?: { fixed?: string[]; broken?: string[] } };
};

export function adoptedRepairChanges(ledger: LedgerEntry[], baselineId: string | undefined, baselineConfig: Record<string, unknown> | undefined, chosenId?: string) {
  const repairs = new Map<string, string>();
  if (!baselineId || !baselineConfig || !chosenId) return repairs;

  const byId = new Map(ledger.map(row => [row.id, row]));
  const path: LedgerEntry[] = [];
  const visited = new Set<string>();
  let id: string | undefined = chosenId;
  while (id && id !== baselineId) {
    const row = byId.get(id);
    if (!row || visited.has(id)) return repairs;
    path.unshift(row);
    visited.add(id);
    id = row.parent_id;
  }
  if (id !== baselineId) return repairs;

  for (const row of path) {
    for (const question of repairs.keys()) {
      if (!row.passed?.includes(question)) repairs.delete(question);
    }
    const fixed = row.labels?.vs_parent?.fixed ?? (row.parent_id === baselineId ? row.labels?.vs_baseline?.fixed : undefined);
    const parent = row.parent_id === baselineId ? baselineConfig : byId.get(row.parent_id!)?.config;
    if (!Array.isArray(fixed) || !parent || !row.changes) continue;
    const changes = configChanges(parent, { ...parent, ...row.changes })
      .sort((left, right) => Number(right.key === "query_rewrite") - Number(left.key === "query_rewrite"));
    for (const question of fixed) {
      if (repairs.has(question) || !row.passed?.includes(question)) continue;
      // A single-parameter run can support one part of a composite repair.
      const supported = changes.filter(({ key }) => ledger.some(other =>
        Object.keys(other.changes ?? {}).length === 1 && other.changes?.[key] === row.changes?.[key]
        && other.labels?.vs_parent?.fixed?.includes(question) && other.passed?.includes(question)));
      const relevant = supported.length === 1 && row.id.endsWith("-D") ? supported : changes;
      const label = relevant.map(({ key, label, before, after }) => {
        const value = row.changes?.[key];
        return value === true || (key === "multi_query" && typeof value === "number" && value > 1) ? label : `${label} ${before}→${after}`;
      }).join(" + ");
      if (label) repairs.set(question, label);
    }
  }
  return repairs;
}
