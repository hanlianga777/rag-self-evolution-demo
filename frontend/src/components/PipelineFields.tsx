import { DataTable } from "./DataTable";
import { useState } from "react";
import { displayText, pipelineValue } from "../display";
import { TruncatedText } from "../ui/Primitives";
import { DrawerShell } from "./Dialog";
import { diffParams, fmtCost, fmtEmpty, fmtLatency, fmtTokens, hasParamValue } from "../presentation/format";
import { parameterHelp, parameterLabel, terms } from "../presentation/terms";

export { parameterNames } from "../display";

type SearchRule = { type: string; allowed: unknown[]; description?: string; options?: {value: unknown; description: string}[] };

export function searchSpaceHelp(key: string, rule: SearchRule): string {
  const options = rule.options?.map(option => `${formatValue(option.value, key)}（${option.description}）`).join("／");
  return [parameterHelp[key] ?? rule.description, options].filter(Boolean).join(" ");
}

export function thinkingLabel(value: unknown): string {
  if (value && typeof value === "object") {
    const saved = value as { thinking?: { type?: string }; reasoning_effort?: string };
    if (saved.thinking?.type === "disabled") return terms.off;
    return saved.thinking?.type === "enabled" ? thinkingLabel(saved.reasoning_effort) : "该版本未记录";
  }
  return pipelineValue(value, "generation_thinking") ?? fmtEmpty("not_recorded");
}

export function formatValue(value: unknown, key?: string): string {
  return pipelineValue(value, key) ?? fmtEmpty();
}

export function SearchSpaceTable({ contract, baseline }: { contract: Record<string, SearchRule>; baseline: Record<string, unknown> }) {
  return <div className="table-scroll"><DataTable className="search-space-table"><thead><tr><th>参数</th>{Object.keys(baseline).length > 0 && <th className="parameter-value">当前 Baseline</th>}<th className="parameter-value">允许范围</th><th>依赖关系</th><th>说明</th></tr></thead><tbody>{Object.entries(contract).map(([key, rule]) => <tr key={key}><td className="muted"><TruncatedText lines={2}>{parameterLabel(key, true)}</TruncatedText></td>{Object.keys(baseline).length > 0 && <td className="parameter-value muted"><TruncatedText lines={2}>{key === "generation_thinking" ? thinkingLabel(baseline[key]) : formatValue(baseline[key], key)}</TruncatedText></td>}<td className="parameter-value muted"><TruncatedText lines={2}>{rule.allowed.map(value => formatValue(value, key)).join(" / ")}</TruncatedText></td><td className="muted"><TruncatedText lines={2}>{key === "top_k" ? `${parameterLabel("candidate_k")}不能小于${parameterLabel("top_k")}` : key === "hybrid_alpha" ? `${parameterLabel("hybrid_search")}已开启` : "—"}</TruncatedText></td><td className="muted"><TruncatedText lines={2}>{searchSpaceHelp(key, rule) || "—"}</TruncatedText></td></tr>)}</tbody></DataTable></div>;
}

export const parameterGroups: Record<string, string[]> = { Query: ["query_rewrite", "multi_query", "hyde", "query_decompose", "alias_mapping"], Retrieval: ["candidate_k", "top_k", "min_score", "hybrid_search", "hybrid_alpha", "metadata_filter", "retrieval_max_tokens"], Rerank: ["rerank"], Generation: ["prompt_strategy", "generation_thinking", "temperature"] };
export function ParameterDiff({ before = {}, after = {} }: { before?: Record<string, unknown>; after?: Record<string, unknown> }) {
  const [open, setOpen] = useState(false);
  const keys = Object.values(parameterGroups).flat().filter(key => key in before || key in after);
  const changed = diffParams(before, after).map(row => row.key).filter(key => keys.includes(key));
  const comparable = keys.filter(key => hasParamValue(before[key]) && hasParamValue(after[key]));
  const render = (selected: string[]) => Object.entries(parameterGroups).map(([name, members]) => { const rows = members.filter(key => selected.includes(key)); return rows.length ? <section className="parameter-group drawer-section" key={name}><h3>{displayText(name)}</h3><div className="table-scroll"><DataTable><thead><tr><th>参数</th><th>{terms.before}</th><th>{terms.after}</th></tr></thead><tbody>{rows.map(key => <tr key={key} className={changed.includes(key) ? "parameter-changed" : ""}><td className="muted">{parameterLabel(key, true)}</td><td className={typeof before[key] === "number" ? "num" : "muted"}>{hasParamValue(before[key]) ? formatValue(before[key], key) : fmtEmpty("not_recorded")}</td><td className={typeof after[key] === "number" ? "num" : "muted"}>{hasParamValue(after[key]) ? formatValue(after[key], key) : fmtEmpty("not_recorded")}</td></tr>)}</tbody></DataTable></div></section> : null; });
  return <div className="parameter-diff">{render(changed)}{!changed.length && <p className="muted">{comparable.length ? "已记录的可比参数一致。" : "未保存可比较的配置。"}</p>}{keys.length > changed.length && <><button className="text-button" onClick={() => setOpen(true)}>{changed.length} 项变化 · 未变参数 {comparable.length - changed.length}</button><DrawerShell open={open} onOpenChange={setOpen} title="完整配置与未变参数"><div className="drawer-body">{render(keys)}</div></DrawerShell></>}</div>;
}

// Fixed presentation conversion, not a live exchange-rate or a billing recalculation.
export const DISPLAY_USD_TO_CNY = 7.2;
export function yuanText(amount: unknown, currency: string): string | null {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || !["CNY", "USD"].includes(currency)) return null;
  return fmtCost(amount * (currency === "USD" ? DISPLAY_USD_TO_CNY : 1));
}

export function estimatedCostText(metrics?: any): string | null {
  const cost = metrics?.cost_estimation || metrics?.estimated_cost;
  if (cost?.status !== "estimated" || typeof cost.amount !== "number" || !Number.isFinite(cost.amount) || cost.amount < 0 || !cost.currency || cost.price_snapshot?.currency !== cost.currency || !Array.isArray(cost.calls) || !cost.calls.length) return null;
  return yuanText(cost.amount, cost.currency);
}

export function ExecutionMetrics({ metrics, compact = false }: { metrics?: any; compact?: boolean }) {
  const stages: any[] = Array.isArray(metrics?.stages) ? metrics.stages.filter((row: any) => row && typeof row.stage_name === "string" && typeof row.duration_ms === "number") : [];
  const names: Record<string, string> = { query_processing: "查询处理", retrieval: "检索总计", vector_search: "Embedding Retrieval", bm25: "BM25", hybrid_fusion: "Hybrid 融合", candidate_selection: "候选筛选", rerank: "Rerank 方式", context_build: "上下文构建", generation: "回答生成", judge: "Judge" };
  const grouped = stages.reduce((result: Record<string, { duration: number; parent?: string }>, stage) => { const value = result[stage.stage_name] || { duration: 0, parent: stage.parent }; value.duration += stage.duration_ms; result[stage.stage_name] = value; return result; }, {});
  const usage = metrics?.token_usage;
  const cost = metrics?.cost_estimation || metrics?.estimated_cost;
  const amount = estimatedCostText(metrics);
  if (compact) {
    const count = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
    const values = [["响应耗时", typeof metrics?.latency_ms === "number" && Number.isFinite(metrics.latency_ms) && metrics.latency_ms >= 0 ? fmtLatency(metrics.latency_ms) : null], ["输入 Token", count(metrics?.input_tokens ?? usage?.generation?.prompt_tokens)], ["输出 Token", count(metrics?.output_tokens ?? usage?.generation?.completion_tokens)], ["估算费用", amount]];
    return <dl className="compact-metrics">{values.filter(([, value]) => value != null && (typeof value !== "number" || Number.isInteger(value) && value >= 0)).map(([label, value]) => <div key={String(label)}><dt>{label}</dt><dd>{typeof value === "number" ? fmtTokens(value) : value}</dd></div>)}</dl>;
  }
  return <section className="execution-metrics"><h3>耗时与 Token</h3><p>回答总耗时：{fmtLatency(metrics?.latency_ms)} · Judge：{Array.isArray(metrics?.judge_stages) && metrics.judge_stages.every((row: any) => typeof row?.duration_ms === "number") && metrics.judge_stages.length ? `${metrics.judge_stages.reduce((sum: number, row: any) => sum + row.duration_ms, 0).toFixed(1)} ms` : "未采集"}</p>{stages.length ? <dl className="report-grid">{Object.entries(grouped).map(([name, value]: [string, any]) => <div key={name}><dt>{value.parent && "↳ "}{names[name] || name}</dt><dd>{value.duration.toFixed(1)} ms</dd></div>)}</dl> : <p className="muted">阶段耗时：未采集</p>}<p>输入 Token：{fmtTokens(metrics?.input_tokens ?? usage?.generation?.prompt_tokens)} · 输出 Token：{fmtTokens(metrics?.output_tokens ?? usage?.generation?.completion_tokens)}</p><p>辅助查询调用：{usage?.auxiliary_queries?.length ?? "未采集"} · Judge Usage：{metrics?.judge_usage ? "已采集" : "未采集"}</p><p>费用：{amount != null ? `${amount}（按调用时配置估算）` : costReason(cost?.reason)}</p><p>TTFT：{metrics?.ttft_ms == null ? "— · 未采集真实首输出时间" : `${metrics.ttft_ms} ms`}</p><p className="muted">检索子阶段已包含在检索总计中，不重复累加。回答耗时与 Judge 分开；Gate 仍采用原回答耗时。</p></section>;
}

export function costReason(reason?: string): string {
  const reasons: Record<string, string> = { price_unavailable: "当前模型价格未配置", model_mismatch: "请求模型与价格配置不匹配", usage_missing: "Usage 未采集", call_timestamp_missing: "调用时间未采集", cache_usage_missing_or_invalid: "缓存 Token 拆分缺失，无法精确估价", usage_missing_or_invalid: "Usage 缺失或无效", cache_usage_inconsistent: "缓存 Token 与总量不一致", billing_period_ambiguous: "计费时段或节假日日历未确认", model_price_not_configured: "当前模型价格未配置", model_not_configured: "模型未记录", price_config_invalid: "价格配置无效", usage_not_collected: "Usage 未采集" };
  return reason ? reasons[reason] || `无法估价：${reason}` : "历史运行未保存完整计费信息，无法准确回算";
}

export function billedCostText(metrics?: any): string {
  const estimate = estimatedCostText(metrics);
  if (estimate != null) return `${estimate}（估算费用）`;
  if (typeof metrics?.token_cost === "number" && metrics.token_cost_status === "MEASURED" && metrics.token_cost_currency && metrics.token_cost_source === "provider_billing") return yuanText(metrics.token_cost, metrics.token_cost_currency) ? `${yuanText(metrics.token_cost, metrics.token_cost_currency)}（Provider 账单费用）` : "费用未采集";
  const reason = metrics?.token_cost_reason || metrics?.token_cost_status;
  return reason && reason !== "MEASURED" ? `费用未采集 · ${reason}` : "费用未采集";
}
