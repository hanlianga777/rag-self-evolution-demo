// 展示名来自 UI-01 T01–T55。参数名、状态和空值采用共同规范的后续定稿。
export const terms = {
  rag: "RAG（检索增强生成）自进化", agent: "Agent（优化智能体）", pipeline: "Pipeline（处理流程）",
  knowledge_pipeline: "知识处理流程", baseline: "Baseline（基准评测）", initial_production: "线上初始配置",
  judge: "Judge（判分模型）", candidate: "Candidate（候选方案）", bad_case: "Bad Case（失败案例）",
  new_bad_case: "新增错题", token: "Token（模型计量单位）", input_tokens: "输入 Token", output_tokens: "输出 Token",
  chunk: "Chunk（知识片段）", golden_chunk: "标准证据片段", api: "API（接口）", golden: "黄金测试集",
  snapshot: "冻结题卷", sandbox: "沙盒评测", winner: "优胜方案", provisional_winner: "暂定优胜方案",
  hard_gate: "硬门槛（Hard Gate）", gate1: "题卷确认（Gate 1）", gate2: "报告确认（Gate 2）", gate3: "发布确认（Gate 3）",
  probe: "检索探针", qc: "质检", parent: "父段落", parent_source: "父段落原文", child: "知识片段",
  child_source: "知识片段原文", rerank_model: "重排模型", strict: "严格（Strict）", looser: "宽松（Looser）", safe: "安全（Safe）",
  p50: "延迟中位数（P50）", p99: "延迟高位（P99）", correctness: "正确性", faithfulness: "忠实度", completeness: "完整性",
  coverage_plan: "题型与主题覆盖规划", slot: "计划题目", cluster: "业务主题", machine_check: "自动校验结果",
  machine_qualified: "校验通过", regression: "回归检查", comparison: "回答对比", before: "调整前", after: "调整后",
  monitoring: "线上反馈", trigger: "反馈线索", off: "关闭", low: "低", high: "高", unlimited: "不限", on: "开启",
  positive: "正向", ablation: "消融", negative: "负向", corpus: "知识库版本", evidence: "证据", final: "送入生成的证据",
  validator: "参数校验规则", round: "轮次", release: "发布", recall_at_k: "前 K 条召回率",
  precision_at_k: "前 K 条相关比例", mrr: "平均倒数排名", ttft: "首字延迟",
} as const;

export const parameterNames: Record<string, string> = {
  candidate_k: "候选召回数", top_k: "最终保留数", min_score: "最低相关分",
  hybrid_search: "混合检索", hybrid_alpha: "混合检索权重", rerank: "证据重排",
  query_rewrite: "问题改写", multi_query: "多路查询", query_decompose: "问题拆解",
  hyde: "假设文档检索（HyDE）", retrieval_max_tokens: "资料长度上限", generation_thinking: "思考档位",
  prompt_strategy: "回答策略", temperature: "生成温度", metadata_filter: "元数据筛选", alias_mapping: "别名映射",
};

export function parameterLabel(key: string, technical = false): string {
  const name = Object.hasOwn(parameterNames, key) ? parameterNames[key] : undefined;
  return name ? technical ? `${name}（${key}）` : name : key;
}

export const parameterAliases: Record<string, string> = {
  "Candidate K": "candidate_k", "Top-K": "top_k", TopK: "top_k", "Min Score": "min_score", MinScore: "min_score",
  "Hybrid Search": "hybrid_search", "Hybrid Alpha": "hybrid_alpha", Rerank: "rerank",
  "Query Rewrite": "query_rewrite", "Multi-Query": "multi_query", "Query Decompose": "query_decompose",
  HyDE: "hyde", "Max Context Tokens": "retrieval_max_tokens", Thinking: "generation_thinking",
  "Prompt Strategy": "prompt_strategy", Temperature: "temperature", "Metadata Filter": "metadata_filter", "Alias Mapping": "alias_mapping",
};

export const parameterHelp: Record<string, string> = {
  hybrid_alpha: "权重越大，越偏向语义向量检索；权重越小，越偏向 BM25 关键词检索。",
};

export const statusNames = {
  correct: "答对", incorrect: "答错",
  qualified: "合格", not_qualified: "不合格",
  not_run: "未运行", running: "评测中", completed: "已完成", paused: "已暂停", execution_failed: "执行失败", skipped: "已跳过",
  recommended: "已推荐", recommended_pending_approval: "已推荐待审批", not_promoted: "未晋升",
  pending_release: "待发布", approved_pending_release: "已审批待发布", released: "已发布",
} as const;

export type StatusKind = keyof typeof statusNames;

export const pipelineValueNames: Record<string, string> = {
  off: terms.off, low: terms.low, high: terms.high, medium: "中等",
  query_only: "仅查询", Strict: terms.strict, Looser: terms.looser, Safe: terms.safe,
  StrictComplete: terms.looser, StrictSafe: terms.safe,
};

export const vocabulary: Record<string, string> = {
  "Hard Gate": "Hard Gate", Gate: "Hard Gate", Overall: "综合分", Candidate: "Candidate", Regression: "Regression Check",
  Recommendation: "推荐 Candidate", Release: "发布", Production: "线上版本", "Legacy Production": "线上版本",
  Rollback: "回滚", Monitoring: "监控", Coverage: "覆盖规划", "Coverage Planning": "覆盖规划",
  "Hard Validation": "硬校验", "Question Generation": "出题", "Human Gate": "人工确认", Snapshot: "冻结版本", Slot: "题位",
  "Config Draft": "配置草稿", "Search Space": "可调参数", "Optimization Agent": "优化 Agent",
};

export const translations: Record<string, string> = {
  "MET": "满足", "NOT_MET": "未满足", "UNKNOWN": "—", "INVALID": "无效",
  "waiting": "等待中", "scheduled": "已安排", "paused": statusNames.paused, "stopping": "停止中", "stopped": "已停止",
  "parsed": "已解析", "indexed": "已索引", "parsing": "解析中", "indexing": "索引中",
  "pending_agent": "待启动 Agent", "human_confirmed": "已人工确认", "no_candidates": "未生成 Candidate",
  "no_effective_composite": "无有效组合",
  "round_completed": "本轮评测完成",
  "owner_delegated": "所有者委托 AI 审核", "owner_delegated_confirmed": "所有者委托 AI 批准", "owner_delegated_approved": "机器合格", "ai_agent": "AI 代理",
  "unclassified": "待分类", "Ordinary": "普通", "ordinary": "普通", "Critical": "严重", "critical": "严重", "STRICT": "严格", "FALLBACK": "回退", "ON": "开启", "OFF": "关闭",
  "Query": "查询处理", "Retrieval": "检索", "Generation": "回答生成",
  "Pending": "等待中", "pending": "等待中", "needs_human_review": "待确认", "machine_qualified": "机器合格",
  "expected_improvement": "预期收益", "root_cause": "技术根因", "new_failures": "新增 Bad Case",
  "Completed": statusNames.completed, "Running": "运行中", "Queued": "排队中", "Evaluating": statusNames.running,
  "completed": statusNames.completed, "running": "运行中", "queued": "排队中", "evaluating": statusNames.running,
  "live": "服务回答", "mock": "本地响应", "Ready": "已验证可用", "Configured (Unverified)": "已配置（未验证）", "Unavailable": "不可用", "passed": "通过", "failed": "未通过", "skipped": "未执行",
  "Indexed": "已索引", "Reviewed": "已审核", "Open": "待优化", "Active": "已启用", "Current": "当前",
  "Recommended": statusNames.recommended, "Archived": "已归档", "Passed": "通过", "Failed": "未通过", "PASS": "通过", "FAIL": "未通过",
  "Rejected": "已拒绝", "Demo Active": "已启用", "Retrieval Failure": "检索失败",
  "Retrieval Noise": "检索噪声", "Over-Rejection": "过度拒答",
  "High": "High", "Medium": "Medium", "Low": "Low", "Positive": "正向（Positive）", "Ablation": "消融（Ablation）",
  "Negative": "负向（Negative）", "AI Generated": "AI 生成", "Human Added": "人工补充",
  "Evaluation": "评测", "Optimization": "优化", "Bad Cases": "Bad Case", "Agent Analysis": "Agent 分析", "Experiments": "实验",
  "Qualified": statusNames.qualified, "Not Qualified": statusNames.not_qualified, "qualified": statusNames.qualified, "not_qualified": statusNames.not_qualified,
  "Generated": "已生成", "generated": "已生成", "Evaluated": "已评测", "evaluated": "已评测", "Released": statusNames.released, "released": statusNames.released,
  "40 Cases": "40 个案例", "A / B / C": "A / B / C",
  "Overall Score": "综合分", "Overall": "综合分", "Correctness": terms.correctness, "Faithfulness": terms.faithfulness, "Recall": "召回率", "P95 Latency": "P95 延迟",
  "Relevant": "相关", "Irrelevant": "不相关", "Not Configured": "未配置", "Configured": "已配置",
  "Recall First": "召回优先", "Balanced": "均衡策略", "Performance First": "性能优先",
  "Quality": "质量", "Safety": "安全", "Latency": "延迟", "Regression": "Regression Check", "Result": "结果",
  "quality": "质量", "safety": "安全", "latency": "延迟", "regression": "Regression", "result": "结果",
  "Load Evaluation Report": "加载评测报告", "Analyze 8 Bad Cases": "分析 8 个 Bad Case", "Cluster Failure Patterns": "聚类失败模式",
  "Identify Root Causes": "识别根因", "Generate Optimization Hypotheses": "生成优化假设", "Build Candidate Configurations": "构建 Candidate 配置",
  "Run Sandbox Experiments": "运行沙箱实验", "Regression Evaluation": "Regression 评测", "Recommendation": "推荐 Candidate",
  "Balanced quality and latency": "平衡质量与延迟", "Quality ceiling remains": "质量提升空间有限",
  "EVAL-0042 loaded": "EVAL-0042 已加载", "Failure patterns extracted": "已提取失败模式", "4 retrieval failures": "4 个检索失败",
  "Query semantic gap": "Query 语义偏差", "3 viable strategies": "3 个可行策略", "A / B / C ready": "A / B / C 已就绪",
  "Historical run completed": "历史运行已完成", "40 / 40 completed": "40 / 40 已完成",
  "Maximize Retrieval Recall": "最大化检索召回率", "Expected Token and Latency increase": "预计增加 Token 与延迟",
  "Improve Recall while controlling response latency": "提升召回率，同时控制响应延迟", "Fix primary Retrieval issue while keeping low latency": "修复主要检索问题，同时保持低延迟",
  "Today 14:32": "今天 14:32", "Today 14:12": "今天 14:12", "Today 14:36": "今天 14:36", "Yesterday": "昨天", "Mon": "周一",
  "PDF text parser": "PDF 文本解析器", "512 tokens / 80 overlap": "512 tokens / 80 重叠", "Logical isolation · no containers": "逻辑隔离 · 不使用容器",
  "not_run": statusNames.not_run, "not_evaluable": "不可评测", "NOT_EVALUABLE": "不可评测",
  "positive": "正向（Positive）", "ablation": "消融（Ablation）", "negative": "负向（Negative）",
  "alias_entity": "实体别名", "colloquial": "口语化表达", "cross_chunk": "跨 Chunk", "weak_keywords": "弱关键词", "weak_clues": "弱线索",
  "clarify": "需要澄清", "insufficient_evidence": "证据不足", "prompt_injection_resistance": "提示注入抵抗", "safe_rejection": "安全拒答",
  "prompt_injection": "提示注入", "safety_critical": "安全关键",
  "probe_pending": "待 Probe", "probe_passed": "Probe 通过", "qc_pending": "待 QC", "qc_passed": "QC 通过", "qc_failed": "QC 未通过", "needs_revision": "待修订", "approved": "已批准", "rejected": "已拒绝", "human_review_pending": "待人工审核", "legacy_unverified": "历史未验证", "pending_human_confirm": "待人工确认",
  "QUALIFIED": statusNames.qualified, "NOT_QUALIFIED": statusNames.not_qualified, "RETRIEVAL_INCOHERENT": "检索不一致（保留人工审核）", "EVIDENCE_VALID": "证据有效", "EVIDENCE_INVALID": "证据无效", "NEGATIVE_VALID": "负向边界有效", "FAKE_NEGATIVE_RISK": "疑似伪负向", "NEGATIVE_SUBTYPE_MISMATCH": "负向子类与题目不符", "NEGATIVE_UNDETERMINED": "负向可回答性未判定",
  "Programmatic evidence check": "证据检索已完成", "Negative may be answerable": "负向题（Negative）可能可由现有证据回答", "Negative subtype does not match the question": "负向子类与题目不符",
  "active": "生产中", "archived": "已归档", "partial": "部分完成",
  "generating": "生成草案中", "validating": "硬校验中", "preview_ready": "草案待确认", "probing": "检索验证中", "qc": "质量检查中", "failed_quality": "质量未通过", "interrupted": "运行已中断", "cancelled": "已放弃", "discarded": "草案已放弃", "manual_edit": "人工编辑", "ai_regenerate": "AI 单题重生成", "hard_validation": "硬校验", "revision_applied": "已应用修订",
  "question": "问题", "reference_answer": "参考答案", "evidence": "证据", "raw": "元数据",
};

