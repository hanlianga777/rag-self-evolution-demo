import { Icon, type IconName } from "../icons";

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
