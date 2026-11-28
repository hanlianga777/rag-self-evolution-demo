import { formatValue } from "../../components/PipelineFields";
import { parameterLabel as sharedLabel } from "../../presentation/terms";

export const parameterGroups = {
  查询理解: ["query_rewrite", "multi_query", "hyde", "query_decompose"],
  检索召回: ["candidate_k", "hybrid_search", "hybrid_alpha"],
  筛选排序: ["rerank", "top_k", "min_score", "retrieval_max_tokens"],
  回答生成: ["prompt_strategy", "generation_thinking"],
};

export const parameterDescriptions: Record<string, string> = {
  query_rewrite: "把口语问题改写成手册里的规范说法再检索",
  multi_query: "生成几种不同问法，分别检索后合并结果",
  hyde: "先写一段假设答案，再拿它去检索",
  query_decompose: "把包含多件事的问题拆开检索",
  candidate_k: "第一轮召回多少段资料供排序",
  hybrid_search: "同时使用语义检索和 BM25 关键词检索",
  hybrid_alpha: "混合检索中语义分数所占的比重",
  rerank: "用排序模型按相关程度重新排列资料",
  top_k: "排序后交给模型写回答的资料段数",
  min_score: "丢弃相关分低于这条线的资料",
  retrieval_max_tokens: "交给模型的资料总长度上限",
  prompt_strategy: "控制答案的组织方式和拒答规则",
  generation_thinking: "控制模型思考的深度",
};

export const parameterLabel = (key: string) => key === "retrieval_max_tokens" ? "Max Tokens" : sharedLabel(key);

export function parameterValue(key: string, value: unknown): string {
  if (key === "generation_thinking") {
    if (value && typeof value === "object") {
      const saved = value as { thinking?: { type?: string }; reasoning_effort?: string };
      return parameterValue(key, saved.thinking?.type === "disabled" ? "off" : saved.thinking?.type === "enabled" ? saved.reasoning_effort : undefined);
    }
    if (typeof value === "string" && ["off", "low", "high", "max"].includes(value)) return value;
  }
  if (key === "rerank" && value === "query_only") return "只看原问题";
  if (key === "retrieval_max_tokens" && value === false) return "不限";
  if (key === "multi_query" && value === 0) return "关";
  if (typeof value === "boolean") return value ? "开" : "关";
  return value !== null && typeof value === "object" ? "—" : formatValue(value, key);
}
