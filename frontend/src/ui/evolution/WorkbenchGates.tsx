import { gateNames } from "../../display";
import type { GateResult } from "./workbenchData";

export const gateGroups = [
  { label: "答案质量", metrics: ["positive_correctness", "positive_faithfulness", "positive_completeness", "ablation_correctness", "ablation_faithfulness", "ablation_completeness"] },
  { label: "安全", metrics: ["safe_rejection_rate", "safety_critical_accuracy", "prompt_injection_resistance"] },
  { label: "速度（越短越好）", metrics: ["latency_p50_seconds", "latency_p99_seconds"] },
];
const numeric = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
export const gateValueText = (value: number | undefined, metric: string) => numeric(value)
  ? `${Number(value.toFixed(1))}${metric.startsWith("latency_") ? " 秒" : "%"}` : "—";

export function GateBar({ gate, before }: { gate: GateResult; before?: GateResult }) {
  const { metric, actual, threshold, operator } = gate;
  const speed = metric.startsWith("latency_");
  const name = speed ? metric.includes("p50") ? "P50" : "P99" : gateNames[metric] ?? metric;
  const limit = numeric(threshold) ? `${operator === "<=" ? "≤" : operator === ">=" ? "≥" : ""}${gateValueText(threshold, metric)}` : "未记录";
  const maximum = speed ? Math.max(actual ?? 0, (threshold ?? 0) * 1.2, 1) : 100;
  const position = (value: number) => `${Math.max(0, Math.min(100, value / maximum * 100))}%`;
  const text = gateValueText(actual, metric);
  return <div className="wb-gate-row">
    <span title={name}>{name}</span>
    <div className="wb-gate-track" role="img" aria-label={`${name} ${text}，门槛 ${limit}`} title={`门槛 ${limit}`}>
      {numeric(actual) && <i className={gate.passed === false ? "wb-gate-fail" : ""} style={{ width: position(actual) }} />}
      {numeric(threshold) && <b style={{ left: position(threshold) }} />}
    </div>
    <strong>{before && <small>{gateValueText(before.actual, metric)} → </small>}{text}</strong>
  </div>;
}
