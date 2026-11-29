export function spaceHanNumbers(text: string): string {
  return text.replace(/(\p{Script=Han})(?=\d)|(\d)(?=\p{Script=Han})/gu, "$& ");
}

export function formatUncertainty(text: string): string {
  return text.replaceAll("未知", "未确认");
}

const empty = {
  missing: "—",
  not_applicable: "—",
  not_run: "未运行",
  not_recorded: "该版本未记录",
} as const;

export function fmtEmpty(kind: keyof typeof empty = "missing") {
  return empty[kind];
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export function fmtCount(value: unknown, total?: unknown): string {
  if (!finite(value)) return fmtEmpty();
  return finite(total) ? `${value}/${total}` : String(value);
}

export function fmtPercent(ratio: unknown): string {
  return finite(ratio) ? `${(ratio * 100).toFixed(1)}%` : fmtEmpty();
}

export function fmtLatency(milliseconds: unknown): string {
  return finite(milliseconds) ? `${(milliseconds / 1000).toFixed(1)} 秒` : fmtEmpty();
}

export function fmtCost(yuan: unknown): string {
  if (!finite(yuan) || yuan < 0) return fmtEmpty();
  const value = yuan > 0 && yuan < 0.01
    ? yuan.toLocaleString("en-US", { minimumSignificantDigits: 2, maximumSignificantDigits: 2 })
    : yuan.toFixed(2);
  return `¥${value}`;
}

export function fmtTokens(value: unknown): string {
  return finite(value) ? value.toLocaleString("en-US") : fmtEmpty();
}

export function hasParamValue(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "number") return finite(value);
  return typeof value !== "string" || !/^(?:\s*|未知|unknown|—|未采集|未记录|该版本未记录)$/i.test(value.trim());
}

function sameValue(before: unknown, after: unknown): boolean {
  if (before === after) return true;
  if (!before || !after || typeof before !== "object" || typeof after !== "object") return false;
  if (Array.isArray(before) !== Array.isArray(after)) return false;
  const first = before as Record<string, unknown>, second = after as Record<string, unknown>;
  const keys = Object.keys(first);
  return keys.length === Object.keys(second).length && keys.every(key => Object.hasOwn(second, key) && sameValue(first[key], second[key]));
}

export function diffParams(before: Record<string, unknown> | null | undefined, after: Record<string, unknown> | null | undefined) {
  return Object.entries(before || {}).flatMap(([key, value]) => {
    const next = after && Object.hasOwn(after, key) ? after[key] : undefined;
    return hasParamValue(value) && hasParamValue(next) && !sameValue(value, next) ? [{ key, before: value, after: next }] : [];
  });
}
