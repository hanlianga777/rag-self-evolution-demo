import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cachedJson } from "../api";
import { CitationButton, SourcePage } from "./CitationDrawer";
import { detailJson } from "../preload";
import { displayText } from "../display";
import { Card, LoadingSkeleton, Status } from "../ui/Primitives";
import { DrawerShell } from "./Dialog";
import { RichContent, readableSourceName } from "./RichContent";

type DocumentFile = {
  id: string;
  name: string;
  pages?: number;
  parent_chunks?: number;
  chunks?: number;
  status?: string;
  index_status?: string;
  pdf_url?: string;
  parser?: string;
  chunk_strategy?: string;
};
type Chunk = {
  chunk_id: string;
  parent_chunk_id?: string;
  page_start?: number;
  page_end?: number;
  token_count?: number;
  parent_section_path?: string;
  section_path?: string;
  chapter?: string;
  chunk_text?: string;
  text?: string;
};
type Detail = Omit<DocumentFile, "chunks"> & {
  parents?: Chunk[];
  chunks?: Chunk[];
  index?: {
    knowledge_config?: {
      parser?: string;
      parser_mode?: string;
      parent_tokens?: number;
      child_tokens?: number;
      overlap_tokens?: number;
      embedding_model?: string;
    };
    chunk_target_tokens?: number;
    chunk_overlap_tokens?: number;
    embedding_model?: string;
    dimension?: number;
    vector_index?: string;
  };
};

const tabs = [["pdf", "PDF 原文"], ["chunks", "分块结果"], ["index", "索引信息"]] as const;
type Tab = typeof tabs[number][0];

export function DocumentDrawer({ document, category, initialPage = 1, onClose }: {
  document: DocumentFile; category: string; initialPage?: number; onClose: () => void;
}) {
  const path = `/api/documents/${encodeURIComponent(document.id)}`;
  const [detail, setDetail] = useState(() => cachedJson<Detail>(path));
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("pdf");
  const [parentId, setParentId] = useState<string>();
  const id = useId();
  useEffect(() => {
    let active = true;
    void detailJson<Detail>(path).then(value => { if (active) setDetail(value); })
      .catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, [path]);

  const name = readableSourceName(document.name);
  const status = detail?.index_status || detail?.status || document.index_status || document.status;
  const pdf = detail?.pdf_url || document.pdf_url;
  const pages = detail?.pages ?? document.pages;
  const tags = [category,
    pages != null && `${pages} 页`,
    document.parent_chunks != null && `${document.parent_chunks} 个 Parent`,
    document.chunks != null && `${document.chunks} 个 Child`,
    status && displayText(status),
  ].filter((tag): tag is string => typeof tag === "string");

  return <DrawerShell open onOpenChange={value => { if (!value) onClose(); }} title={name}
    titleTooltip={document.name} headerTags={tags} className="document-drawer">
    <div className="document-inspector">
      <div className="tabs document-tabs" role="tablist" aria-label="文档详情">
        {tabs.map(([key, label], index) => <button type="button" key={key} id={`${id}-${key}`}
          role="tab" aria-selected={tab === key} aria-controls={`${id}-panel`} tabIndex={tab === key ? 0 : -1}
          className={tab === key ? "active" : ""} data-label={label} onClick={() => setTab(key)}
          onKeyDown={event => {
            const next = { ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2 }[event.key];
            if (next == null) return;
            event.preventDefault();
            setTab(tabs[next][0]);
            event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
          }}>{label}</button>)}
      </div>
      <div className="document-tab-content" id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`}>
        <div className="document-pdf-document" hidden={tab !== "pdf"}>
          {pdf ? <DocumentPdf document={document} pages={pages} initialPage={initialPage} />
          : !detail && !error ? <LoadingSkeleton label="正在读取 PDF 原文" />
          : <Card variant="secondary">未记录 PDF 原文链接，可查看分块结果。</Card>}
        </div>
        {tab === "pdf" ? null : error ? <p role="alert">{error}</p>
          : !detail ? <LoadingSkeleton label="正在读取文档处理结果" />
          : tab === "chunks" ? <DocumentChunks detail={detail} parentId={parentId} onSelect={setParentId} source={pdf ? document : undefined} />
          : <DocumentIndex detail={detail} document={document} status={status} />}
      </div>
    </div>
  </DrawerShell>;
}

function DocumentPdf({ document, pages, initialPage }: { document: DocumentFile; pages?: number; initialPage: number }) {
  const viewport = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLElement>(null);
  const count = pages || 1;
  const selected = Math.max(1, Math.min(initialPage, count));
  useLayoutEffect(() => {
    if (viewport.current && start.current) viewport.current.scrollTop = start.current.offsetTop;
  }, [selected]);
  return <div className="document-pdf-reader" ref={viewport} role="region" aria-label="PDF 原文滚动阅读区" tabIndex={0}>
    {Array.from({ length: count }, (_, index) => {
      const page = index + 1;
      return <figure key={page} ref={page === selected ? start : undefined}>
        <figcaption>第 {page}{pages ? ` / ${pages}` : ""} 页</figcaption>
        <div className="document-pdf-image"><SourcePage lazy={page !== selected} source={{ document_id: document.id, document: document.name, page_start: page }} /></div>
      </figure>;
    })}
  </div>;
}

function pageRange(chunk: Chunk) {
  const { page_start: start, page_end: end } = chunk;
  return start == null ? "页码未记录" : `第 ${start}${end != null && end !== start ? `–${end}` : ""} 页`;
}

function DocumentChunks({ detail, parentId, onSelect, source }: {
  detail: Detail; parentId?: string; onSelect: (id: string) => void; source?: DocumentFile;
}) {
  const groups = (detail.parents || []).map((parent, index) => ({
    id: parent.chunk_id,
    label: `Parent ${index + 1}`,
    heading: parent.parent_section_path || parent.section_path || parent.chapter,
    parent,
    children: [] as Chunk[],
  }));
  const byId = new Map(groups.map(group => [group.id, group]));
  const unlinked: Chunk[] = [];
  for (const child of detail.chunks || []) {
    const group = child.parent_chunk_id && byId.get(child.parent_chunk_id);
    (group ? group.children : unlinked).push(child);
  }
  const options = [...groups, ...(unlinked.length ? [{ id: "", label: "未关联 Parent 的分块", heading: undefined, parent: undefined, children: unlinked }] : [])];
  const selected = options.find(group => group.id === parentId) || options[0];
  if (!selected) return <Card variant="secondary">这份文档还没有已保存的分块。</Card>;
  return <div className="document-chunks">
    <Card className="document-parent-list" aria-label="Parent 列表" tabIndex={0}>
      {options.map(group => <button type="button" key={group.id} className="secondary" aria-pressed={group.id === selected.id} onClick={() => onSelect(group.id)}>
        <span><strong>{group.label}</strong>{group.parent && <small>{pageRange(group.parent)}</small>}</span>
        {group.heading && <span className="document-name" title={group.heading}>{group.heading}</span>}
        <small>{group.children.length} 个{group.parent ? " Child" : "分块"}</small>
      </button>)}
    </Card>
    <Card className="document-children" aria-label="选中 Parent 的分块">
      <header><strong>{selected.label}{selected.heading && ` · ${selected.heading}`}</strong>
        {selected.parent && <small>{pageRange(selected.parent)}{selected.parent.token_count != null && ` · ${selected.parent.token_count.toLocaleString("zh-CN")} token`}</small>}
      </header>
      <div className="document-child-list" key={selected.id} role="region" aria-label="Child 分块内容" tabIndex={0}>
        {!selected.children.length && <Card variant="secondary">这个 Parent 暂无已保存的 Child。</Card>}
        {selected.children.map((child, index) => <article className="document-child" key={child.chunk_id}>
        <header><small>{selected.parent ? "Child" : "分块"} {index + 1}</small>
          {child.page_start != null && source
            ? <CitationButton citation={{ document_id: source.id, document: source.name, page_start: child.page_start,
              page_end: child.page_end, section_path: child.section_path, content_preview: child.chunk_text || child.text }}>{pageRange(child)}</CitationButton>
            : <small>{pageRange(child)}</small>}
        </header>
        <RichContent mode="evidence" text={child.chunk_text || child.text || "正文未记录"} />
        </article>)}
      </div>
    </Card>
  </div>;
}

function DocumentIndex({ detail, document, status }: { detail: Detail; document: DocumentFile; status?: string }) {
  const index = detail.index;
  const config = index?.knowledge_config;
  const sizes = [["Parent", config?.parent_tokens], ["Child", config?.child_tokens ?? index?.chunk_target_tokens],
    ["重叠", config?.overlap_tokens ?? index?.chunk_overlap_tokens]] as const;
  const chunkSizes = sizes.filter(([, size]) => size != null).map(([name, size]) => `${name} ${size}`).join(" / ");
  const embedding = index?.embedding_model || config?.embedding_model;
  const parser = config?.parser ? [config.parser, config.parser_mode].filter(Boolean).join(" ") : detail.parser || document.parser;
  const chunkStrategy = chunkSizes || detail.chunk_strategy || document.chunk_strategy;
  const vectorIndex = index?.dimension != null ? index.vector_index : undefined;
  return <Card className="document-index"><dl>
    <dt>版面解析</dt><dd>{displayText(parser || "未记录")}</dd>
    <dt>分块方式</dt><dd>{displayText(chunkStrategy || "未记录")}</dd>
    <dt>Embedding</dt><dd>{displayText(embedding || "未记录")}{index?.dimension != null && ` · ${index.dimension} 维`}</dd>
    <dt>向量索引</dt><dd>{displayText(vectorIndex || "未记录")}</dd>
    <dt>关键词检索</dt><dd>BM25（检索时计算）</dd>
    <dt>索引状态</dt><dd>{status ? <Status value={status} /> : "未记录"}</dd>
  </dl></Card>;
}
