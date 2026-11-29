import { ChunkBrowser } from "../components/ChunkBrowser";
import { DocumentDrawer } from "../components/DocumentDrawer";
import { readableSourceName } from "../components/RichContent";
import { BusinessTopicCoverage } from "../components/BusinessTopicCoverage";
import { IconLabel, type IconName } from "../ui/icons";
import { DataTable } from "../components/DataTable";
import { PageShell } from "../components/PageShell";
import { useEffect, useRef, useState } from "react";
import { FileText, Search } from "lucide-react";
import { ConfirmDialog } from "../components/Dialog";
import { Card, Section, Status, EmptyState } from "../ui/Primitives";
import { apiUrl, getJson, invalidateReads } from "../api";
import { useHoverPrefetch } from "../preload";
import { goldenCached, goldenFetch } from "../goldenCache";
import { displayText } from "../display";

type CorpusOperation = { id: string; status: string; stage: string; completed: number; total: number; error?: string };
const isCorpusActive = (status?: string) => status === "running" || status === "recovering" || status === "retry_wait";
const stageName: Record<string, string> = { queued: "排队", validate: "校验文件", build: "准备索引", parse: "解析 PDF", chunk: "生成 Parent / Child", coverage: "K-means 覆盖规划", embedding: "生成 Embedding", index: "更新索引", activate: "切换当前 Corpus", golden: "保存知识库状态", completed: "已完成", failed: "更新失败" };

export function KnowledgePage({ data, onChanged }: { data: any; onChanged?: () => void }) {
  const knowledgeScope = JSON.stringify([data.workspace?.current_corpus_fingerprint, data.documents]);
  const retainedPipeline = goldenCached<any>(knowledgeScope, "/api/pipeline");
  const firstKnowledge = data.overview?.knowledge;
  const [selected, setSelected] = useState<{ document: any }>();
  const [browserOpen, setBrowserOpen] = useState(false);
  const [knowledge, setKnowledge] = useState<any>(retainedPipeline?.knowledge || firstKnowledge || {});
  const documentVersion = JSON.stringify(data.documents || []), previousDocuments = useRef(documentVersion);
  useEffect(() => {
    // A changed document set must not join an older in-flight Pipeline read.
    if (previousDocuments.current !== documentVersion) { invalidateReads(); previousDocuments.current = documentVersion; }
    const accept = (value: any) => {
      setKnowledge(value || {});
      if (isCorpusActive(value?.operation?.status)) { setOperation(value.operation); setBusy(true); }
    };
    if (firstKnowledge) { accept(firstKnowledge); return; }
    let cancelled = false;
    void goldenFetch<any>(knowledgeScope, "/api/pipeline").then(value => { if (!cancelled) accept(value.knowledge); }).catch(reason => {
      if (!cancelled) setError(String(reason));
    });
    return () => { cancelled = true; };
  }, [documentVersion, firstKnowledge]);
  const [query, setQuery] = useState("");
  const [operation, setOperation] = useState<CorpusOperation | undefined>(() => {
    const current = (retainedPipeline?.knowledge || firstKnowledge)?.operation;
    return isCorpusActive(current?.status) ? current : undefined;
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(!!operation);
  const [modelAction, setModelAction] = useState<{ title: string; url: string; method: string; file?: File } | null>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const allDocuments = data.documents || [];
  const search = query.trim().toLowerCase();
  const documents = allDocuments.filter((doc: any) => [doc.name, readableSourceName(doc.name)]
    .some(name => name.toLowerCase().includes(search)));
  const open = (document: any) => setSelected({ document });

  useEffect(() => {
    if (!operation?.id || !isCorpusActive(operation.status)) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const next = await getJson<CorpusOperation>(`/api/corpus-operations/${operation.id}`);
        if (cancelled) return;
        setOperation(next);
        if (!isCorpusActive(next.status)) { setBusy(false); void getJson<any>("/api/pipeline").then(value => { if (!cancelled) { setKnowledge(value.knowledge || {}); } }); onChanged?.(); }
      } catch (caught) { if (!cancelled) { setError(String(caught)); setBusy(false); } }
    };
    const timer = window.setInterval(() => void poll(), 1000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [operation?.id, operation?.status]);
  const start = async (url: string, method: string, file?: File) => {
    setBusy(true); setError(""); setOperation(undefined);
    try {
      const response = await fetch(apiUrl(url), { method, headers: file ? { "Content-Type": "application/pdf" } : undefined, body: file });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || `请求失败（${response.status}）`);
      setOperation(result); onChanged?.();
      if (!isCorpusActive(result.status)) { setBusy(false); if (result.status === "completed") onChanged?.(); }
      return true;
    } catch (caught) { setError(caught instanceof Error ? caught.message : "请求失败"); setBusy(false); return false; }
  };
  const upload = (file?: File) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf") || file.size > 50 * 1024 * 1024) { setError("请选择不超过 50 MB 的 PDF"); return; }
    setModelAction({ title: `确认上传并索引 ${file.name}`, url: `/api/documents?filename=${encodeURIComponent(file.name)}`, method: "POST", file });
    if (uploadInput.current) uploadInput.current.value = "";
  };
  const hover = useHoverPrefetch();
  return <PageShell className="page knowledge-page" page="knowledge" actions={<>
    <button className="secondary" disabled={!allDocuments.length} onClick={() => setBrowserOpen(true)}>分块浏览器</button>
    <button className="secondary" disabled={busy} onClick={() => uploadInput.current?.click()}>新增文档</button>
    <button className="secondary" disabled={busy} onClick={() => setModelAction({ title: "确认重建 Knowledge Pipeline", url: "/api/knowledge/rebuild", method: "POST" })}>重建 Knowledge Pipeline</button>
    <input ref={uploadInput} type="file" accept="application/pdf,.pdf" aria-label="选择 PDF 文档" hidden onChange={event => upload(event.target.files?.[0])} />
  </>}>

    <ConfirmDialog open={!!modelAction} onOpenChange={open => !open && setModelAction(null)} title={modelAction?.title || "确认更新知识库"} busy={busy} onConfirm={() => { const next = modelAction; setModelAction(null); if (next) void start(next.url, next.method, next.file); }}><p>将更新知识库并重建索引，会调用 Embedding 模型并产生费用。</p><p>知识库变更后，Golden 和 Baseline 可能需要重新确认。</p></ConfirmDialog>
    {error && <p className="error-notice" role="alert">{error}</p>}
    {knowledge.corpus_switch?.status === "blocked" && <p className="error-notice" role="alert">知识库索引待修复。{knowledge.corpus_switch.error}</p>}
    {operation && <div className={operation.status === "failed" ? "error-notice" : "success-notice"} role="status"><strong>{operation.status === "recovering" ? "正在从断点恢复" : operation.status === "retry_wait" ? "有文档等待重试" : stageName[operation.stage] || "更新知识资产"}</strong>{operation.total > 0 && ` · ${operation.completed} / ${operation.total}`}{operation.error && <p>失败阶段：{stageName[operation.stage] || "更新知识资产"}；原因：{operation.error}</p>}</div>}

    {(knowledge.legacy || knowledge.operation?.status === "failed") && <p className="knowledge-notice">{knowledge.legacy ? "当前使用旧版知识索引。" : "知识资产更新失败，保留上一个有效版本。"}{knowledge.operation?.error && ` ${knowledge.operation.error}`}</p>}
    <KnowledgeSummary documents={allDocuments} index={knowledge.index} />
    <ChunkBrowser open={browserOpen} onClose={() => setBrowserOpen(false)} />
    <BusinessTopicCoverage key={JSON.stringify([knowledgeScope, data.workspace?.current_golden_id])} />

    <Section title={<IconLabel name="doc">文档列表</IconLabel>} action={<div className="header-actions"><label className="search"><Search size={15} /><input aria-label="搜索文档" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索文档" /></label></div>}><div className="table-scroll knowledge-documents-scroll" tabIndex={0} aria-label="文档列表表格"><DataTable><thead><tr><th>文档名</th><th>文档类别</th><th className="num">页数</th><th className="num">Parent 数</th><th className="num">Child 数</th><th>解析状态</th><th>索引状态</th><th>操作</th></tr></thead><tbody>{documents.map((doc: any) => <tr key={doc.id} {...hover([`/api/documents/${doc.id}`])} role="button" tabIndex={0} onClick={() => open(doc)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); open(doc); } }}><td><button className="text-button detail-button" onClick={event => { event.stopPropagation(); open(doc); }}><FileText size={15} /><span className="document-name" title={doc.name}>{readableSourceName(doc.name)}</span></button></td><td>{documentCategory(doc)}</td><td className="num">{doc.pages ?? "待解析"}</td><td className="num">{doc.parent_chunks ?? "—"}</td><td className="num">{doc.chunks}</td><td className="muted">{doc.parse_status ? displayText(doc.parse_status) : doc.status === "Indexed" ? "已解析" : doc.status ? displayText(doc.status) : "待解析"}</td><td><Status value={doc.index_status || doc.status || "—"} /></td><td><div className="header-actions"><button className="secondary small" onClick={event => { event.stopPropagation(); open(doc); }}>查看</button><button className="text-button quiet-danger document-delete" disabled={busy} onClick={event => { event.stopPropagation(); setModelAction({ title: `确认删除 ${doc.name}`, url: `/api/documents/${doc.id}`, method: "DELETE" }); }} onKeyDown={event => event.stopPropagation()}>删除</button></div></td></tr>)}{!documents.length && <tr><td colSpan={8}><EmptyState title="还没有匹配的文档">添加 PDF 文档后可查看解析和索引结果。</EmptyState></td></tr>}</tbody></DataTable></div></Section>

    {selected && <DocumentDrawer key={JSON.stringify([selected.document.id, knowledge.identity?.corpus_snapshot_id])}
      document={selected.document} category={documentCategory(selected.document)}
      onClose={() => setSelected(undefined)} />}
  </PageShell>;
}

function documentCategory(doc: { name: string; category?: string }) {
  if (doc.category && doc.category !== "其他") return doc.category;
  return doc.name.match(/^ABB[_\s]+IRB[_\s]*\d+[_\s]+(产品手册|产品规格)/i)?.[1] || doc.category || "未分类";
}

type DocumentCounts = { pages?: number; parent_chunks?: number; chunks?: number };

type KnowledgeIndex = { embedding_model?: string; vector_index?: string; keyword_retrieval?: string };

function KnowledgeSummary({ documents, index }: { documents: DocumentCounts[]; index?: KnowledgeIndex }) {
  const sum = (key: keyof DocumentCounts) => documents.every(doc => typeof doc[key] === "number")
    ? documents.reduce((total, doc) => total + doc[key]!, 0) : undefined;
  const pages = sum("pages"), parents = sum("parent_chunks"), children = sum("chunks");
  const format = (count: number | undefined) => count?.toLocaleString("zh-CN") ?? "—";
  const values: [IconName, string, string][] = [
    ["doc", "文档", `${documents.length} 份${pages == null ? "" : ` · ${format(pages)} 页`}`],
    ["chunk", "Parent", format(parents)],
    ["chunk", "Child", format(children)],
    ["coverage", "平均每个 Parent", parents && children != null ? `${(children / parents).toFixed(1)} 个 Child` : "—"],
  ];
  const vectorIndex = index?.vector_index?.startsWith("FAISS ") ? "FAISS" : index?.vector_index;
  return <section className="ui-card knowledge-summary" aria-label="知识库汇总">
    <dl>{values.map(([icon, label, value]) => <div key={label}>
      <dt><IconLabel name={icon}>{label}</IconLabel></dt><dd title={value}>{value}</dd>
    </div>)}
      {index?.embedding_model && vectorIndex && index.keyword_retrieval && <div>
        <dt><IconLabel name="data">Embedding / 索引</IconLabel></dt>
        <dd>
          <span className="knowledge-index-model" title={index.embedding_model}>{index.embedding_model}</span>
          <small className="knowledge-index-caption">{vectorIndex} + {index.keyword_retrieval} 混合索引</small>
        </dd>
      </div>}
    </dl>
  </section>;
}
