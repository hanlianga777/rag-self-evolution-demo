import { useEffect, useState, type ReactNode } from "react";
import { getJson } from "../api";
import { fmtPercent } from "../presentation/format";
import { HoverCard } from "../ui/HoverCard";
import { Icon, IconLabel } from "../ui/icons";
import { CitationButton, type CitationSource } from "./CitationDrawer";
import { DrawerShell } from "./Dialog";
import { readableSourceName } from "./RichContent";
import { citationPlainText } from "./answerMarkup";

type Sample = CitationSource & { chunk_id: string; document: string; page_start: number; content_preview: string };
type Topic = {
  name: string;
  size?: number | null;
  quota?: number | null;
  ablation_quota?: number | null;
  negative_quota?: number | null;
  actual_question_count?: number | null;
  source_documents?: string[];
  representative_children?: Sample[];
};
type TopicCoverage = {
  child_count?: number;
  group_version_mismatch?: boolean;
  topics: Topic[];
};

const count = (value?: number | null) => value?.toLocaleString("zh-CN") ?? "—";

function TopicBar({ ratio }: { ratio: number }) {
  return <span className="knowledge-topic-bar" aria-hidden="true"><i style={{ width: fmtPercent(ratio) }} /></span>;
}

export function BusinessTopicCoverage() {
  const [coverage, setCoverage] = useState<TopicCoverage>();
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Topic>();
  const openDetails = (topic?: Topic) => { setSelected(topic); setOpen(true); };
  useEffect(() => {
    let current = true;
    void getJson<TopicCoverage>("/api/knowledge/topics").then(value => {
      if (current) setCoverage(value);
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, []);

  const topics = coverage?.topics || [];
  const total = coverage?.child_count;
  const share = (topic: Topic) => total && topic.size != null ? topic.size / total : undefined;
  const columns: { label: string; available: boolean; cell: (topic: Topic) => ReactNode }[] = [
    { label: "片段数", available: topics.some(topic => topic.size != null), cell: topic => count(topic.size) },
    { label: "占比", available: topics.some(topic => share(topic) != null), cell: topic => {
      const ratio = share(topic);
      return ratio == null ? "—" : <span className="topic-table-share">{fmtPercent(ratio)}<TopicBar ratio={ratio} /></span>;
    } },
    { label: "来源文档", available: topics.some(topic => topic.source_documents?.length), cell: topic => topic.source_documents?.length
      ? <div className="topic-source-tags">{topic.source_documents.map(name => {
        const fullName = readableSourceName(name);
        const part = fullName.match(/第 \d+ 部分$/)?.[0];
        return <span className="ui-tag" key={name} title={fullName}>
          <span className={part ? "topic-source-full" : undefined}>{fullName}</span>
          {part && <span className="topic-source-part">{part}</span>}
        </span>;
      })}</div> : "—" },
    { label: "正向题位", available: topics.some(topic => topic.quota != null), cell: topic => count(topic.quota) },
    { label: "消融题位", available: topics.some(topic => topic.ablation_quota != null), cell: topic => count(topic.ablation_quota) },
    { label: "负向题位", available: topics.some(topic => topic.negative_quota != null), cell: topic => count(topic.negative_quota) },
    { label: "实际出题数", available: topics.some(topic => topic.actual_question_count != null), cell: topic => count(topic.actual_question_count) },
  ];
  const visibleColumns = columns.filter(column => column.available);

  return <section className="ui-card knowledge-coverage" aria-label="业务主题覆盖">
    <header className="knowledge-coverage-header">
      <h2><IconLabel name="coverage">业务主题覆盖</IconLabel>
        <HoverCard content="按文档章节划分主题。K-means 提出小节分组，小节和片段的业务族占比均达 60% 时保留，其余按手册二级编号归组。主题片段按正文去重，占比以全库 Child 为分母。">
          <span className="ui-kc-info" tabIndex={0} aria-label="口径说明"><Icon name="info" size={13} /></span>
        </HoverCard>
      </h2>
      {topics.length > 0 && <button type="button" className="text-button" aria-haspopup="dialog"
        onClick={() => openDetails()}>查看详情</button>}
    </header>
    {topics.length ? <ul className="knowledge-topic-grid">
      {topics.map(topic => {
        const ratio = share(topic);
        return <li key={topic.name}>
          <button type="button" className="knowledge-topic-card ui-card-clickable" aria-haspopup="dialog"
            onClick={() => openDetails(topic)}>
            <strong title={topic.name}>{topic.name}</strong>
            {topic.size != null && <small>{count(topic.size)} 个片段</small>}
            {ratio != null && <TopicBar ratio={ratio} />}
          </button>
        </li>;
      })}
    </ul> : <p className="ui-card ui-card-secondary" role="status">{failed ? "知识主题读取失败" : coverage ? "当前知识库暂无业务主题" : "正在读取业务主题"}</p>}
    <DrawerShell title="主题覆盖详情" className="topic-coverage-drawer" open={open} onOpenChange={setOpen}>
      <div className="drawer-body">
        {total != null && <p className="topic-coverage-intro">全库有 {count(total)} 个 Child，按章节划分为 {topics.filter(topic => topic.size != null).length} 个业务主题，主题内用 K-means 细分小节，Golden Dataset 按主题大小分配正向题位，小主题有保底题位。</p>}
        {coverage?.group_version_mismatch && <p className="pending-note" role="status">分组版本已变化，需要重新映射</p>}
        <div className="table-scroll topic-table-frame">
          <table className="business-topics" aria-label="业务主题表格">
            <thead><tr><th scope="col">主题</th>{visibleColumns.map(({ label }) => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{topics.map(topic => <tr key={topic.name} className="business-topic-row"
              data-selected={selected === topic} onClick={() => setSelected(topic)}>
              <th scope="row"><button type="button" className="text-button business-topic-toggle"
                aria-expanded={selected === topic} onClick={event => { event.stopPropagation(); setSelected(topic); }}>{topic.name}</button></th>
              {visibleColumns.map(({ label, cell }) => <td key={label}>{cell(topic)}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
        {selected && <TopicRepresentatives topic={selected} />}
      </div>
    </DrawerShell>
  </section>;
}

function TopicRepresentatives({ topic }: { topic: Topic }) {
  return <section className="ui-card topic-representatives" aria-label={`${topic.name}代表片段`}>
    <h3><IconLabel name="chunk">代表片段</IconLabel> <span>· {topic.name}</span></h3>
    {topic.representative_children?.length ? <ul>
      {topic.representative_children.map(sample => {
        const text = Array.from(citationPlainText(sample.content_preview).replace(/\s+/g, " ").trim());
        return <li key={sample.chunk_id}>
          <p>{text.slice(0, 80).join("")}{text.length > 80 && "…"}</p>
          <div className="topic-sample-source">
            <span title={sample.document}>{readableSourceName(sample.document)}</span>
            <CitationButton citation={sample}>第 {sample.book_page_start ?? sample.page_start} 页</CitationButton>
          </div>
        </li>;
      })}
    </ul> : <p className="muted">暂无可定位到原页的代表片段。</p>}
  </section>;
}
