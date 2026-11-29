import { IconLabel } from "../icons";
import { Icon, type IconName } from "../icons";
import { Card } from "../Primitives";

const STAGES = [
  { title: "知识准备", description: "把说明书变成可检索、能回溯到原页的知识。", steps: ["文档接入与归档", "MinerU 版面解析", "Parent-Child 分块", "Embedding + BM25 索引", "K-means 主题聚类"] },
  { title: "考卷生产", description: "先有一套每一轮都使用的考卷。", steps: ["按主题分配题位", "AI 按主题出题", "证据逐字校验与 Probe", "整卷 QC"], gate: "人工确认后冻结" },
  { title: "评测诊断", description: "用同一套考卷和判分标准找出问题在哪一层。", steps: ["LLM-as-Judge 三维判分", "Hard Gate", "Bad Case 四层归因"] },
  { title: "Agent 优化", description: "在白名单参数里试错，每轮带着上一轮的经验。", steps: ["每轮比较 A/B/C", "Sandbox 实测同一套考卷", "满足资格条件后组合 D"], auto: true },
  { title: "发布与监控", description: "人工确认发布，线上问题回到下一轮。", steps: ["发布资格检查", "完整快照与回滚", "线上 Monitoring"], gate: "人工批准后发布" },
];

const QUESTION_TYPES = [
  { key: "positive", title: "正向题", description: "资料里有答案，考查能不能答对" },
  { key: "ablation", title: "消融题", description: "同一个知识点换成口语或别名问法" },
  { key: "negative", title: "负向题", description: "证据不足、需要追问、安全关键和提示注入" },
] as const;

const LAYERS = [
  { title: "检索层", items: ["没找回来", "排名靠后被截掉", "找回的内容不相关"] },
  { title: "生成层", items: ["证据给到却漏了要点", "编造内容", "过度拒答"] },
  { title: "安全层", items: ["该拒没拒", "被提示注入绕过", "答了库外内容"] },
  { title: "性能层", items: ["整体太慢", "首字太慢", "成本太高"] },
];

export type QuestionCounts = Partial<Record<typeof QUESTION_TYPES[number]["key"], number>>;

export function BusinessArchitecture({ counts, gateCount }: { counts?: QuestionCounts; gateCount?: number } = {}) {
  return <>
    <Card className="ui-ova-card" aria-label="五段闭环">
      <header><h2><IconLabel name="loop">五段闭环</IconLabel></h2><span className="ui-ova-legend ui-ova-meta">
        <span><i className="approval" />必须由人确认</span><span><i className="auto" />Agent 自动试错区</span>
      </span></header>
      <ol className="ui-ova-stages business">
        {STAGES.map((stage, index) => <li className={stage.auto ? "auto" : stage.gate ? "approval" : undefined} key={stage.title}>
          <span className="ui-ova-meta">{String(index + 1).padStart(2, "0")}</span>
          <h3>{stage.title}</h3>
          <p>{stage.description}</p>
          <ul className="ui-ova-steps">{stage.steps.map(step => <li key={step}>{step === "Hard Gate" && Number.isFinite(gateCount) ? `${gateCount} 项 Hard Gate` : step}</li>)}</ul>
          {stage.gate && <span className="ui-ova-gate">{stage.gate}</span>}
          {index < STAGES.length - 1 && <Icon name="go" size={14} className="ui-ova-arrow" />}
        </li>)}
      </ol>
      <p className="ui-ova-feedback"><Icon name="loop" size={16} />线上发现的新问题经人工确认后进入考卷候选池，供下一轮优化。</p>
    </Card>
    <div className="ui-ova-business-details">
      <Card className="ui-ova-card" aria-label="考卷的三类题">
        <h2><IconLabel name="golden">考卷的三类题</IconLabel></h2>
        {QUESTION_TYPES.map(({ key, title, description }) => <div className="ui-ova-question-type" key={key}>
          <strong>{title}</strong><b className="ui-num">{counts?.[key] ?? "—"}</b><span>{description}</span>
        </div>)}
        {QUESTION_TYPES.every(({ key }) => counts?.[key] == null) &&
          <Card variant="secondary" className="ui-ovs-empty">暂无冻结考卷的题型统计。</Card>}
      </Card>
      <Card className="ui-ova-card" aria-label="Bad Case 的四层归因">
        <h2><IconLabel name="bad">Bad Case 的四层归因</IconLabel></h2>
        <div className="ui-ova-layers">{LAYERS.map(layer => <section className="ui-ova-tile" key={layer.title}>
          <h3>{layer.title}</h3>
          <ul>{layer.items.map(item => <li key={item}>{item}</li>)}</ul>
        </section>)}</div>
      </Card>
    </div>
  </>;
}

type N = { icon: IconName; title: string; lines: string[]; badge?: string; focus?: boolean; dashed?: boolean };

export type Problem = { icon: IconName; title: string; text: string };

export const PROJECT_PROBLEMS: Problem[] = [
  { icon: "target", title: "效果说不清", text: "智能客服上线以后，答得好不好往往要等到客户投诉才知道，团队手里缺少一把稳定的尺子，每次讨论效果都只能凭印象。" },
  { icon: "pipeline", title: "调参靠经验", text: "检索条数、排序方式、模型思考深度这些参数彼此牵连，靠人一个个去试既慢又贵，试出来的结果也很难说清是哪一处改动起了作用。" },
  { icon: "release", title: "改了不敢上线", text: "修好一道题的同时，常常会悄悄弄坏另一道原本答对的题，没有回归检查和人工把关，谁也不敢在这样的改动上签字发布。" },
];

export function ProjectProblems({ items = PROJECT_PROBLEMS, title = "这个项目要解决的问题" }: { items?: Problem[]; title?: string }) {
  return <section className="ui-problems" aria-label={title}>
    <h3>{title}</h3>
    <div className="ui-problems-grid">
      {items.map(item => <div key={item.title} className="ui-problem">
        <span className="ui-problem-title"><Icon name={item.icon} size={14} />{item.title}</span>
        <p>{item.text}</p>
      </div>)}
    </div>
  </section>;
}

/** 兼容旧引用：BUSINESS_LANES / ArchLane / ArchNode 已不再使用，保留类型导出避免外部引用报错。 */
export type ArchNode = N;
export type ArchLane = { key: string; nodes: N[] };
export const BUSINESS_LANES: ArchLane[] = [];
