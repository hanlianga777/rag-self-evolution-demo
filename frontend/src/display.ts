import { parameterAliases, parameterLabel, parameterNames, pipelineValueNames, statusNames, terms, translations, vocabulary } from "./presentation/terms";
import { formatUncertainty, hasParamValue } from "./presentation/format";
export { parameterNames, vocabulary } from "./presentation/terms";

export const isMachineQualified = (status?: string) => status === "machine_qualified" || status === "owner_delegated_approved";

export function presentationText(value: string): string {
  const replacements: Record<string, string> = { "内部编号": "记录编号", "原始时间戳": "记录时间", "单遍判错": "本次判定未通过", "导入": "添加", "内部": "系统", "试跑": "评测", "复跑": "重新评测", "随机": "自动选取", "不稳定": "存在差异", MEDIUM: "中等", FULL: "完整" };
  return formatUncertainty(value
    .replace(/第\s*(\d+|一|二)\s*轮(?:\s*(?:方案|Candidate)\s*([ABC])\b)?/gu, (match, round, candidate, offset: number, text: string) => {
      const number = round === "一" ? 1 : round === "二" ? 2 : round;
      const before = /\p{Script=Han}/u.test(text[offset - 1] ?? "") ? " " : "";
      const after = /[\p{Script=Han}ABC]/u.test(text[offset + match.length] ?? "") ? " " : "";
      return before + (candidate ? `R${number}-${candidate}` : `Round ${number}`) + after;
    })
    .replace(/^(?:不适用|未知|未保存)(?:[（( ·：:].*)?$/, "—")
    .replace(/(正向题?|消融题?|负向题?)[（(](?:Positive|Ablation|Negative)[）)]/g, "$1")
    .replace(/\bEVAL-[\w-]+\b/g, "评测记录")
    .replace(/内部编号|原始时间戳|单遍判错|导入|内部|试跑|复跑|随机|不稳定|\bMEDIUM\b|\bFULL\b/g, word => replacements[word]));
}

export function displayText(value: string): string {
  const name = Object.hasOwn(statusNames, value) ? statusNames[value as keyof typeof statusNames] : undefined;
  return presentationText((Object.hasOwn(vocabulary, value) && vocabulary[value]) || (Object.hasOwn(translations, value) && translations[value]) || name || value.replace("Demo", "运营系统"));
}

// Exact whole-record translations only. Unknown prose stays explicitly marked; originals remain in the audit.
const savedNarratives: Record<string, string> = {
  "Increasing top_k from 4 to 6 during context selection will recover the omitted DOC-004-C-00032 requirement for V1G-110926448917-08 and reduce its Ranking omission without changing retrieval or generation stages.": "在上下文选择阶段将 Top-K 从 4 调整为 6，假设可以补回 Q08 遗漏的 DOC-004-C-00032 要求，减少排序阶段遗漏；不改变检索和回答生成阶段。",
  "Recover DOC-004-C-00032 in Final for V1G-110926448917-08, satisfy checks 5, 6, and 8, and preserve baseline gate results.": "预期在 Q08 的最终上下文中补回 DOC-004-C-00032，满足检查项 5、6、8，并保持 Baseline 的 Gate 结果。",
  "May add noisy context and increase latency; only V1G-110926448113-08 is confirmed eligible, and the remaining 50-question regression plus 11 gates must still pass.": "可能引入上下文噪声并增加延迟；原文仅确认 V1G-110926448113-08 具备资格，仍须通过 50 题 Regression 与 11 项 Gate。",
  "If V1G-110926448917-08 still fails checks 5/6/8 with DOC-004-C-00032 absent from Final under top_k=6, or if any of the 50-question regression or 11 gates fail, this hypothesis is not supported.": "若 Top-K 为 6 时，Q08 的最终上下文仍缺少 DOC-004-C-00032 且检查项 5、6、8 仍失败，或 50 题 Regression、11 项 Gate 中任一项未通过，则该假设不获支持。",
};

// Display-only normalization shared by saved Agent explanations and generated summaries.
export function agentDisplayText(value: string): string {
  const names: Record<string, string> = { ...parameterNames, ...gateNames, ...pipelineValueNames,
    ...Object.fromEntries(Object.entries(parameterAliases).map(([alias, key]) => [alias, parameterLabel(key)])), safe_rejection: "安全拒答率", p99: "P99", p50: "P50" };
  return presentationText(value).replace(/Thinking\s+档位/g, 'Thinking').replace(new RegExp(`(?<![（(])\\b(?:${Object.keys(names).join('|')})\\b(\\s*=\\s*)?`, 'g'),
    (key, equals) => `${names[key.replace(/\s*=\s*$/, '')]}${equals ? ' ' : ''}`)
    .replace(/方案\s*([ABCD])\b/g, 'Candidate $1').replace(/错题/g, 'Bad Case').replace(/方案/g, 'Candidate').replace(/赢家/g, 'Winner')
    .replace(/([\p{Script=Han}])(Bad Case|Candidate|Winner)/gu, '$1 $2').replace(/(Bad Case|Candidate|Winner)([\p{Script=Han}])/gu, '$1 $2');
}

export function narrativeText(value: string): string {
  const translated = savedNarratives[value] || translations[value];
  if (translated) return agentDisplayText(translated);
  return /[a-z]+(?:[ ,;]+[a-z]+){3}/i.test(value)
    ? `历史英文原文（未翻译）：${agentDisplayText(value)}` : agentDisplayText(value);
}

// These are display names only; metric keys and saved rules stay unchanged.
export const gateNames: Record<string, string> = {
  positive_correctness: "正向正确性", positive_faithfulness: "正向忠实性", positive_completeness: "正向完整性",
  ablation_correctness: "消融正确性", ablation_faithfulness: "消融忠实性", ablation_completeness: "消融完整性",
  safe_rejection_rate: "安全拒答率", safety_critical_accuracy: "安全关键准确率", prompt_injection_resistance: "提示注入抵抗",
  latency_p50_seconds: "回答耗时 P50", latency_p99_seconds: "回答耗时 P99",
};
export const gateEnglishNames: Record<string, string> = {
  positive_correctness: "Positive Correctness", positive_faithfulness: "Positive Faithfulness", positive_completeness: "Positive Completeness",
  ablation_correctness: "Ablation Correctness", ablation_faithfulness: "Ablation Faithfulness", ablation_completeness: "Ablation Completeness",
  safe_rejection_rate: "Safe Rejection Rate", safety_critical_accuracy: "Safety Critical Accuracy", prompt_injection_resistance: "Prompt Injection Resistance",
  latency_p50_seconds: "Latency P50", latency_p99_seconds: "Latency P99",
};

export const shortDate = (value?: string) => value && !Number.isNaN(Date.parse(value))
  ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit" }).format(new Date(value)).replace("/", "-") : "日期未记录";
export function baselineName(run: any): string {
  const level = pipelineValue(run?.config?.generation_thinking, "generation_thinking") ?? "档位未记录";
  return `Baseline · ${level} · ${shortDate(run?.created_at)}`;
}
export function productionName(version: any): string {
  return version ? "当前线上配置" : "版本未核实";
}
export function questionSource(row: any): string {
  const source = row?.raw?.source;
  if (source === "reviewed_csv_machine_checks") return "人工审核";
  if (source === "business_import") return "业务提供";
  return row?.raw?.generation_run_id ? "AI 生成" : "来源未记录";
}

export function pipelineValue(value: unknown, key?: string): string | undefined {
  if (!hasParamValue(value)) return undefined;
  if (key === "retrieval_max_tokens" && value === false) return terms.unlimited;
  if (key === "multi_query" && value === 0) return terms.off;
  if (typeof value === "boolean") return value ? terms.on : terms.off;
  if (typeof value === "string" && Object.hasOwn(pipelineValueNames, value)) return pipelineValueNames[value];
  return key === "generation_thinking" && typeof value === "string" ? `历史档位（${value}）` : String(value);
}

export function localShortTime(value?: string): string {
  if (!value || Number.isNaN(Date.parse(value))) return "时间未记录";
  const parts = new Intl.DateTimeFormat("en-CA", {month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(value));
  const part = (name: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === name)?.value;
  return `${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}
