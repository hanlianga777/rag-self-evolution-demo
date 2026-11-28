import { parameterLabel } from "../../presentation/terms";
import { Icon } from "../icons";
import { Card, Tag } from "../Primitives";

const STEPS = [
  { title: "查询理解", params: ["query_rewrite", "multi_query", "hyde", "query_decompose"], tip: "把口语问题改写成更好检索的问法，或先写一段假设答案再去检索。" },
  { title: "检索召回", params: ["candidate_k", "hybrid_search", "hybrid_alpha"], tip: "向量检索看语义，BM25 看原词，两者按权重融合后得到候选池。" },
  { title: "筛选排序", params: ["rerank", "top_k", "min_score", "retrieval_max_tokens"], tip: "Rerank 重新打分并过滤，把命中的 Child 换成完整的 Parent 交给模型。" },
  { title: "回答生成", params: ["prompt_strategy", "generation_thinking", "temperature"], tip: "按回答策略组织答案，安全警告在前，句末用角标标出原页。" },
];

export type ArchitectureModels = {
  parser?: string;
  embedding?: string;
  dimension?: number;
  rerank?: string;
  generation?: string;
  judge?: string;
  vectorIndex?: string;
};

export function TechArchitecture({ models = {} }: { models?: ArchitectureModels } = {}) {
  const tiles = [
    { role: "PDF 版面解析", name: models.parser, provider: models.parser?.startsWith("MinerU") ? "OpenDataLab" : undefined },
    { role: "Embedding", name: models.embedding, provider: models.embedding?.startsWith("text-embedding-") ? "阿里云百炼" : undefined,
      detail: Number.isFinite(models.dimension) ? `${models.dimension} 维` : undefined },
    { role: "Rerank", name: models.rerank, provider: models.rerank?.startsWith("qwen") ? "阿里云百炼" : undefined },
    { role: "生成", name: models.generation, provider: models.generation?.startsWith("deepseek-") ? "深度求索" : undefined },
    { role: "Judge · LLM-as-Judge", name: models.judge, provider: models.judge?.startsWith("deepseek-") ? "深度求索" : undefined },
    { role: "向量索引", name: models.vectorIndex?.startsWith("FAISS") ? "FAISS" : models.vectorIndex, provider: models.vectorIndex?.startsWith("FAISS") ? "Meta 开源" : undefined },
    { role: "关键词索引", name: "BM25", provider: "经典算法" },
    { role: "记录与快照", name: "SQLite", provider: "开源" },
  ];
  return <>
    <Card className="ui-ova-card" aria-label="在线问答链路">
      <header><h2>在线问答链路</h2><span className="ui-ova-meta">标签为 Agent 可调参数</span></header>
      <ol className="ui-ova-stages technical">
        {STEPS.map((step, index) => <li key={step.title}>
          <span className="ui-ova-meta">{String(index + 1).padStart(2, "0")}</span>
          <h3>{step.title}</h3>
          <p>{step.tip}</p>
          <div className="ui-ova-params">{step.params.map(key => <Tag key={key} text={parameterLabel(key)} />)}</div>
          {index < STEPS.length - 1 && <Icon name="go" size={14} className="ui-ova-arrow" />}
        </li>)}
      </ol>
    </Card>
    <Card className="ui-ova-card" aria-label="模型与存储">
      <h2>模型与存储</h2>
      <div className="ui-ova-models">{tiles.map(tile => <div className={`ui-ova-tile${tile.name ? "" : " missing"}`} key={tile.role}>
        <span className="ui-ova-meta">{tile.role}{tile.detail && ` · ${tile.detail}`}</span>
        <b title={tile.name}>{tile.name || "型号未记录"}</b>
        {tile.provider && <span className="ui-ova-meta">{tile.provider}</span>}
      </div>)}</div>
    </Card>
  </>;
}

/** 兼容旧引用。 */
export type TechTag = { label: string; tunable?: boolean };
export type TechGroup = { title: string; tags: TechTag[] };
export type TechLayer = { key: string; groups: TechGroup[] };
export const TECH_LAYERS: TechLayer[] = [{ key: "pipeline", groups: STEPS.map(step => ({ title: step.title, tags: step.params.map(key => ({ label: parameterLabel(key), tunable: true })) })) }];
