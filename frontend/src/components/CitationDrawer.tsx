import { useState, type ReactNode } from "react";
import { apiUrl } from "../api";
import type { Citation } from "../types";
import { Icon, IconLabel } from "../ui/icons";
import { DrawerShell } from "./Dialog";
import { answerMarkup } from "./answerMarkup";
import { readableSourceName } from "./RichContent";

type PageSource = { document_id?: string; document?: string; page_start?: number };
export type CitationSource = PageSource & Partial<Pick<Citation,
  "page_end" | "book_page_start" | "book_page_end" | "section_path" | "content_preview">>;

export function SourcePage({ source, lazy = false }: { source: PageSource; lazy?: boolean }) {
  const { document_id, document, page_start } = source;
  if ((!document_id && !document) || page_start == null || !Number.isInteger(page_start) || page_start < 1) {
    return <p className="muted">引用未记录本地 PDF 或页码。</p>;
  }
  const query = new URLSearchParams({ page: String(page_start) });
  if (document_id) query.set("document_id", document_id);
  if (document) query.set("name", document);
  const url = apiUrl(`/api/source-page?${query}`);
  return <PageImage key={url} url={url} page={page_start} lazy={lazy} />;
}

function PageImage({ url, page, lazy }: { url: string; page: number; lazy: boolean }) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  if (state === "error") return <p role="status" className="muted">本机原页暂不可用。</p>;
  return <>
    {state === "loading" && !lazy && <p role="status">正在渲染原页…</p>}
    <img className="citation-page-image" src={url} alt={`PDF 原页 · 第 ${page} 页`}
      loading={lazy ? "lazy" : "eager"} decoding="async" data-loading={state === "loading" || undefined}
      onLoad={() => setState("ready")} onError={() => setState("error")} />
  </>;
}

export function CitationDrawer({ citation, onClose }: { citation: CitationSource | null; onClose: () => void }) {
  if (!citation) return null;
  const start = citation.book_page_start ?? citation.page_start;
  const end = citation.book_page_end ?? citation.page_end;
  return <DrawerShell className="citation-drawer" stack open onOpenChange={open => !open && onClose()} title="引用原页">
    <div className="drawer-body citation-body">
      <p><strong title={citation.document}>{citation.document ? readableSourceName(citation.document) : "引用文档"}</strong>
        {start != null && ` · 第 ${start}${end != null && end !== start ? `–${end}` : ""} 页`}
        {start !== citation.page_start && citation.page_start != null && ` · PDF 第 ${citation.page_start} 页`}</p>
      {citation.section_path && <p>{citation.section_path}</p>}
      {citation.content_preview && <section className="ui-card citation-quote">
        <h3><IconLabel name="cite">命中原文</IconLabel></h3>
        {answerMarkup(citation.content_preview, 'citation')}
      </section>}
      <SourcePage source={citation} />
    </div>
  </DrawerShell>;
}

export function CitationButton({ citation, children }: { citation: CitationSource; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="text-button" onClick={() => setOpen(true)}><Icon name="cite" />{children}</button>
    <CitationDrawer citation={open ? citation : null} onClose={() => setOpen(false)} />
  </>;
}
