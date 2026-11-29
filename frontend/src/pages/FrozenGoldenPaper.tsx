import { useEffect, useRef, useState, type ReactNode } from "react";
import { errorMessage, getJson, postJson } from "../api";
import { answerMarkup, citationPlainText } from "../components/answerMarkup";
import { CaseAnswer } from "../components/CaseAnswer";
import { CitationDrawer, type CitationSource } from "../components/CitationDrawer";
import { DataTable } from "../components/DataTable";
import { ConfirmDialog, DrawerShell } from "../components/Dialog";
import { answerPageLocation, readableSourceName } from "../components/RichContent";
import { displayText, localShortTime, presentationText } from "../display";
import { goldenCached, goldenFetch } from "../goldenCache";
import { detailJson } from "../preload";
import { HoverCard } from "../ui/HoverCard";
import { Icon, IconLabel } from "../ui/icons";
import { Card, LoadingSkeleton, TruncatedText } from "../ui/Primitives";
import { goldenScore } from "./FrozenQuestionDetails";

type Source = {
  chunk_id?: string;
  document_id?: string;
  document_name?: string;
  page_start?: number;
  page_end?: number;
  quote?: string;
  chunk_text?: string;
};
type ProbeSummary = { status?: string; score?: number | null; classification?: string; execution_status?: string };
type Question = {
  id: string;
  slot?: string;
  test_category?: string;
  subtype?: string;
  method?: string;
  negative_subtype?: string;
  stage?: string;
  topic?: string;
  difficulty?: string;
  question?: string;
  reference_answer?: string;
  validity?: boolean | null;
  evidence?: { source_chunk_ids?: string[]; evidence_key_points?: string[] }[];
  locations?: Source[];
  sources?: Source[];
  probe?: ProbeSummary;
  qc_score?: number | null;
  human_reviewed?: boolean;
  source?: string;
  created_at?: string;
  review_status?: string;
};
type Paper = { id: string; created_at: string; generation_run_id?: string; questions: Question[] };
type PaperView = { paper: Paper };
type CandidateList = { rows: Question[]; total: number };
type Hit = { chunk_id?: string; matched_child_ids?: string[] };
type Artifact = { status?: string; created_at?: string };
type Probe = Artifact & ProbeSummary & {
  reason?: string;
  question_validity_reason?: string;
  retrieval_observation?: string;
  probe_details?: {
    classification?: string;
    probe_execution_status?: string;
    retrieval_trace?: { final?: Hit[] };
    vector?: { top_k?: Hit[] };
  };
};
type Qc = Artifact & {
  score?: number;
  threshold?: number;
  reason?: string;
  checks?: Record<string, unknown>;
  content_validation?: { checks?: Record<string, unknown>; checks_complete?: boolean;
    scope_valid?: boolean; safety_valid?: boolean; prohibited_clear?: boolean };
  ablation_valid?: boolean;
  ablation_reason?: string;
  issues?: string[];
  qc_input_evidence?: Source[];
};
type QuestionDetails = {
  stage?: string;
  probe_status?: string;
  probe_history?: Probe[];
  qc_history?: (Qc & { result?: Qc })[];
  evidence_details?: { chunks?: Source[] }[];
};
type DocumentLink = { id: string; name: string };
type BaselineCases = { id: string; status: string; dataset_version_id: string; cases?: { question_id: string; passed?: boolean }[] };
type Evidence = { label: string; documentLabel?: string; pageLabel?: string; citation: CitationSource };
type QualityKind = "probe" | "qc";

const groups = [["positive", "正向"], ["ablation", "消融"], ["negative", "负向"]] as const;
const negativeNames: Record<string, string> = {
  insufficient_evidence: "证据不足", clarify: "需要追问", safety_critical: "安全关键",
  safe_rejection: "安全关键", prompt_injection: "提示注入", prompt_injection_resistance: "提示注入",
};
const stageNames: Record<string, string> = { query: "查询理解", retrieval: "检索", generation: "生成" };
const difficultyNames: Record<string, string> = { easy: "简单", medium: "中等", hard: "复杂" };
const sourceNames: Record<string, string> = {
  reviewed_csv_machine_checks: "人工题稿导入", reviewed_csv: "审定题稿导入", business_import: "业务提供", ai_generated: "AI 生成",
};
const reviewNames: Record<string, string> = {
  human_review_pending: "待人工审核", needs_revision: "待修订", approved: "已确认", rejected: "已拒绝",
};
const category = (row: Question) => groups.find(([key]) => key === row.test_category)?.[1];
const subtype = (row: Question) =>
  (row.test_category === "negative" && negativeNames[row.negative_subtype || ""]) || row.subtype || row.method;
const questionText = (row: Question) => presentationText(row.question || "—");
const cellText = (value?: string) => {
  const text = value?.trim();
  return text && !/^[-–—]+$/.test(text) ? text : undefined;
};

export function useFrozenPaper(id?: string) {
  const path = id && `/api/governance/frozen-paper/${encodeURIComponent(id)}`;
  const [result, setResult] = useState<{ id: string; view?: PaperView; error?: string }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!id || !path) return;
    let active = true;
    void goldenFetch<PaperView>(id, path, async () => {
      const view = await getJson<PaperView>(path);
      if (view?.paper?.id !== id || !Array.isArray(view.paper.questions)) throw new Error("冻结考卷响应不完整");
      return view;
    }).then(view => {
      if (active) setResult({ id, view });
    }).catch(error => { if (active) setResult({ id, error: errorMessage(error) }); });
    return () => { active = false; };
  }, [id, path, retry]);
  return {
    view: (result?.id === id ? result?.view : undefined) ?? (id && path ? goldenCached<PaperView>(id, path) : undefined),
    error: result?.id === id ? result?.error : undefined,
    retry: () => { setResult(undefined); setRetry(value => value + 1); },
  };
}

// Keep the answer verbatim. Emphasize technical values that already occur in its text.
function emphasizeValues(text: string) {
  return text.replace(/\*\*[^*]+\*\*|\x60[^\x60]+\x60|\b(?:3HAC\d+-\d+|M\d+[x×]\d+(?:\s+\d+\.\d+)?(?:\s+Lafre)?|IP\d{2}|\d+(?:\.\d+)?\s*(?:N\s*[·⋅]?\s*m|Hz|mm|kg|V|A)\b)|[+-]?\d+(?:\.\d+)?\s*°C|\d+\s*个/g,
    value => value.startsWith("**") || value.startsWith("\x60") ? value : `**${value}**`);
}


function sourcesFor(row: Question, documents: Map<string, string>, chunks: Source[] = []): Evidence[] {
  const raw = row.locations?.length ? row.locations : row.sources?.length ? row.sources :
    (row.evidence ?? []).flatMap(entry => (entry.source_chunk_ids ?? []).map<Source>((id, index) => ({
      chunk_id: id, quote: entry.evidence_key_points?.[index] ?? entry.evidence_key_points?.join("\n"),
    })));
  const evidence = new Map<string, Evidence>();
  for (const entry of raw) {
    const chunk = chunks.find(item => item.chunk_id === entry.chunk_id);
    const documentId = entry.document_id || chunk?.document_id || entry.chunk_id?.match(/^(DOC-.+?)(?:-V\d+)?-C-\d+$/)?.[1];
    const name = entry.document_name || chunk?.document_name || (documentId && documents.get(documentId));
    const original = entry.quote || entry.chunk_text || chunk?.chunk_text;
    const start = answerPageLocation(name, entry.page_start ?? chunk?.page_start);
    const end = answerPageLocation(name, entry.page_end ?? chunk?.page_end);
    if (!name && !original) continue;
    const documentLabel = name && readableSourceName(name);
    const pageLabel = start.book == null ? undefined :
      `第 ${start.book}${end.book != null && end.book !== start.book ? `–${end.book}` : ""} 页`;
    const label = [documentLabel, pageLabel].filter(Boolean).join(" · ");
    const key = JSON.stringify([documentId || name || entry.chunk_id, start.pdf, end.pdf ?? start.pdf]);
    const existing = evidence.get(key);
    if (existing) {
      const quotes = existing.citation.content_preview?.split("\n") || [];
      if (original && !quotes.includes(original)) existing.citation.content_preview = [...quotes, original].join("\n");
    } else {
      evidence.set(key, { label, documentLabel, pageLabel, citation: { document_id: documentId, document: name,
        page_start: start.pdf, page_end: end.pdf, book_page_start: start.book, book_page_end: end.book, content_preview: original } });
    }
  }
  return [...evidence.values()];
}

function ResultMark({ value, yes, no }: { value?: boolean; yes: string; no: string }) {
  if (typeof value !== "boolean") return <span className="muted">—</span>;
  return <Icon name={value ? "correct" : "incorrect"} label={value ? yes : no}
    className={`ui-result-icon ${value ? "correct" : "incorrect"}`} />;
}

function probeResult(probe?: ProbeSummary) {
  if (!probe) return undefined;
  if (probe.execution_status === "failed") return "执行失败";
  if (probe.classification === "RETRIEVAL_INCOHERENT") return "证据未召回全";
  if (["passed", "probe_passed"].includes(probe.status || "")) return "通过";
  if (["failed", "needs_revision"].includes(probe.status || "")) return "未通过";
}

function PaperComposition({ rows, baseline, group, onGroup, onQuestion }: {
  rows: Question[]; baseline: Map<string, boolean>; group: string; onGroup: (value: string) => void; onQuestion: (row: Question) => void;
}) {
  const sections = groups.map(([key, label]) => {
    const types = new Map<string, Question[]>();
    let count = 0;
    for (const row of rows) {
      if (row.test_category !== key) continue;
      const name = subtype(row) || "未记录子类型";
      const existing = types.get(name);
      if (existing) existing.push(row);
      else types.set(name, [row]);
      count++;
    }
    return { key, label, count, types };
  });
  const toggle = (key: string) => onGroup(group === key ? "all" : key);
  return <Card className="golden-composition">
    <header>
      <h2><IconLabel name="split">考卷构成</IconLabel></h2>
      <button type="button" className="text-button" aria-pressed={group === "all"} onClick={() => onGroup("all")}>全部 {rows.length} 题</button>
    </header>
    <div className="golden-type-bar" aria-label="题型比例">
      {sections.filter(section => section.count > 0).map(({ key, label, count }) =>
        <button type="button" key={key} data-group={key} style={{ flexGrow: count }} aria-pressed={group === key}
          aria-label={`筛选${label} ${count} 题`} onClick={() => toggle(key)}>{label} {count}</button>)}
    </div>
    <div className="golden-type-grid">
      {sections.map(({ key, label, count, types }) => <section key={key}>
        <h3><button type="button" className="text-button" aria-pressed={group === key} disabled={!count} onClick={() => toggle(key)}>
          <IconLabel name={key === "positive" ? "golden" : key === "ablation" ? "compare" : "gate"}>{label}题</IconLabel>
        </button></h3>
        <dl>{[...types].map(([name, questions]) => <div key={name}>
          <dt title={name}>{name}</dt>
          <dd><span>{questions.length}</span><div className="golden-type-points">{questions.map(row => {
            const result = baseline.get(row.id);
            const label = row.slot || "题号未记录";
            const verdict = result === true ? "Baseline 答对" : result === false ? "Baseline 答错" : "Baseline 无记录";
            return <HoverCard key={row.id} className="golden-point-host"
              content={<><strong>{label} · {verdict}</strong><p>{questionText(row)}</p></>}>
              <button type="button" className="golden-type-point"
                aria-label={`${label} · ${verdict} · ${questionText(row)}`}
                data-result={result === true ? "pass" : result === false ? "fail" : "unknown"}
                onClick={() => onQuestion(row)} />
            </HoverCard>;
          })}</div></dd>
        </div>)}</dl>
      </section>)}
    </div>
    {baseline.size > 0 && <div className="golden-point-legend">
      <span className="muted">Baseline</span>
      <span><i data-result="pass" />答对</span><span><i data-result="fail" />答错</span>
      {rows.some(row => !baseline.has(row.id)) && <span><i data-result="unknown" />无记录</span>}
    </div>}
  </Card>;
}

export function FrozenGoldenPaper({ view, tab, baselineId }: { view: PaperView; tab: "run" | "import"; baselineId?: string }) {
  const { paper } = view;
  const pool = tab === "import";
  const [candidates, setCandidates] = useState<CandidateList>();
  const [poolError, setPoolError] = useState("");
  const [retry, setRetry] = useState(0);
  const [baseline, setBaseline] = useState<{ id: string; results: Map<string, boolean> }>();
  const [documents, setDocuments] = useState(new Map<string, string>());
  const [group, setGroup] = useState("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Question>();
  const [citation, setCitation] = useState<CitationSource | null>(null);
  const scroll = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    void getJson<DocumentLink[]>("/api/documents").then(items => {
      if (active && Array.isArray(items)) setDocuments(new Map(items.map(item => [item.id, item.name])));
    }).catch(() => {});
    if (pool) void getJson<CandidateList>("/api/governance/recent-candidates").then(value => {
      if (active) setCandidates(value);
    }).catch(reason => { if (active) setPoolError(errorMessage(reason)); });
    return () => { active = false; };
  }, [pool, retry]);

  useEffect(() => {
    if (!baselineId || pool) return;
    let active = true;
    void detailJson<BaselineCases>(`/api/evaluations/${encodeURIComponent(baselineId)}/comparison-cases`).then(run => {
      if (!active || run.id !== baselineId || run.status !== "completed" || run.dataset_version_id !== paper.id) return;
      const ids = new Set(paper.questions.map(row => row.id));
      const results = new Map<string, boolean>();
      for (const item of run.cases || []) {
        if (ids.has(item.question_id) && typeof item.passed === "boolean") results.set(item.question_id, item.passed);
      }
      setBaseline({ id: baselineId, results });
    }).catch(() => {});
    return () => { active = false; };
  }, [baselineId, pool, paper]);

  const rows = pool ? candidates?.rows ?? [] : paper.questions;
  const verdicts = baseline && baseline.id === baselineId ? baseline.results : new Map<string, boolean>();
  const query = search.trim().toLowerCase();
  const filtered = rows.filter(row => (group === "all" || row.test_category === group)
    && [row.slot, row.question, questionText(row)].some(value => value?.toLowerCase().includes(query)));
  const evidence = new Map(rows.map(row => [row.id, sourcesFor(row, documents).filter(({ citation }) =>
    (cellText(citation.document_id) || cellText(citation.document)) &&
    Number.isInteger(citation.page_start) && (citation.page_start ?? 0) > 0)]));
  const columns: { label: string; width: number; pin?: "slot" | "question"; render: (row: Question) => ReactNode }[] = [
    { label: "题号", width: 52, pin: "slot", render: row => cellText(row.slot) },
    { label: "题目", width: 240, pin: "question", render: row => {
      const question = cellText(questionText(row));
      return question ? <TruncatedText lines={1} hoverOnly>{question}</TruncatedText> : undefined;
    } },
    { label: "题型", width: 54, render: category },
    { label: "子类型", width: 108, render: row => cellText(subtype(row)) },
    { label: "证据", width: 256, render: row => {
      const sources = evidence.get(row.id) || [];
      const source = sources[0];
      if (!source) return;
      const name = source.documentLabel?.match(/第 \d+ 部分$/)?.[0] ??
        source.documentLabel?.replace(/^IRB 1200 产品规格$/, "IRB 1200 规格");
      return <HoverCard className="golden-table-evidence"
        content={sources.map(({ label }, index) => <div key={index}>{label}</div>)}>
        <button type="button" className="text-button" aria-label={source.label}
          onClick={event => { event.stopPropagation(); setCitation(source.citation); }}>
          <Icon name="cite" />
          <span>{[name, source.pageLabel].filter(Boolean).join(" · ")}</span>
        </button>
      </HoverCard>;
    } },
    ...(pool ? [
      { label: "来源", width: 116, render: (row: Question) => {
        const source = cellText(row.source);
        return source && (sourceNames[source] || displayText(source));
      } },
      { label: "生成时间", width: 116, render: (row: Question) => {
        const value = cellText(row.created_at);
        const label = value && cellText(localShortTime(value));
        return label ? <time dateTime={value} title={value}>{label}</time> : undefined;
      } },
      { label: "状态", width: 120, render: (row: Question) => {
        const status = cellText(row.review_status);
        return status ? <IconLabel name="status">{reviewNames[status] || displayText(status)}</IconLabel> : undefined;
      } },
    ] : []),
    { label: "主题簇", width: 114, render: row => cellText(row.topic) },
    { label: "难度", width: 54, render: row => difficultyNames[row.difficulty || ""] || cellText(row.difficulty) },
    { label: "出题方式", width: 88, render: row => cellText(row.method) },
    { label: "考查环节", width: 92, render: row => stageNames[row.stage || ""] || cellText(row.stage) },
    { label: "硬校验", width: 68, render: row => typeof row.validity === "boolean"
      ? <ResultMark value={row.validity} yes="硬校验通过" no="硬校验未通过" /> : undefined },
    { label: "Probe", width: 138, render: row => {
      const result = probeResult(row.probe);
      const score = row.probe?.score;
      const label = result === "证据未召回全" ? "未召回全" : result;
      return typeof score === "number" ? <HoverCard content={`${result || "结论未记录"} · 分数 ${goldenScore(score)}`}>
        <span tabIndex={0}>{label || "结论未记录"}</span>
      </HoverCard> : label;
    } },
    { label: "QC 分数", width: 72,
      render: row => typeof row.qc_score === "number" ? goldenScore(row.qc_score) : undefined },
    { label: "人工审核", width: 88,
      render: row => typeof row.human_reviewed === "boolean" ? <span className="golden-cell-status">
        <Icon name={row.human_reviewed ? "checks" : "time"} />{row.human_reviewed ? "已确认" : "未确认"}</span> : undefined },
    { label: "Baseline", width: 76, render: row => !pool && verdicts.has(row.id)
      ? <ResultMark value={verdicts.get(row.id)} yes="Baseline 答对" no="Baseline 答错" /> : undefined },
    { label: "详情", width: 52, render: row => <button type="button" className="text-button"
      onClick={event => { event.stopPropagation(); setSelected(row); }}>详情</button> },
  ];
  const visibleColumns = columns.filter(column => rows.some(row => column.render(row) != null));

  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [group, search]);

  return <div className="golden-paper">
    {!pool && <PaperComposition rows={rows} baseline={verdicts} group={group} onGroup={setGroup} onQuestion={setSelected} />}
    <Card className="golden-table-card">
      <header className="golden-table-toolbar">
        <div className="golden-table-heading"><h2><IconLabel name="golden">{pool ? "候选题" : "试题列表"}</IconLabel></h2>
          {(!pool || candidates) && <span className="muted" aria-live="polite">
            {pool && candidates && candidates.total > rows.length ? `最近 ${rows.length} 道 · 共 ${candidates.total} 道` : `${filtered.length} 题`}
          </span>}
        </div>
        {!pool && <label className="search golden-search"><Icon name="search" size={14} />
          <input type="search" aria-label="搜索题目" placeholder="搜索题号或题目" value={search} onChange={event => setSearch(event.target.value)} />
        </label>}
      </header>
      {poolError ? <p role="alert">{poolError} <button className="text-button" onClick={() => { setPoolError(""); setRetry(value => value + 1); }}>重试</button></p>
        : pool && !candidates ? <LoadingSkeleton label="正在读取候选题" />
        : filtered.length ? <div ref={scroll} className="table-scroll golden-paper-scroll" tabIndex={0} role="region" aria-label="题目表格滚动区域">
          <DataTable className="golden-paper-table" aria-label={pool ? "候选池题目" : "当前测试集题目"}
            style={{ width: `max(100%, ${visibleColumns.reduce((sum, column) => sum + column.width, 0)}px)` }}>
            <thead><tr>{visibleColumns.map(column => <th key={column.label} scope="col" data-pin={column.pin}
              style={{ width: column.width }}>{column.label}</th>)}</tr></thead>
            <tbody>{filtered.map(row => <tr key={row.id} onClick={() => setSelected(row)}>
              {visibleColumns.map(column => <td key={column.label} data-pin={column.pin}>{column.render(row) ?? "—"}</td>)}
            </tr>)}</tbody>
          </DataTable>
        </div> : <p className="muted">{pool ? "候选池暂无题目。" : "没有符合条件的题目。"}</p>}
    </Card>
    {selected && <PaperQuestionDrawer key={selected.id} row={selected} cutoff={pool ? undefined : paper.created_at}
      documents={documents} onClose={() => setSelected(undefined)} />}
    <CitationDrawer citation={citation} onClose={() => setCitation(null)} />
  </div>;
}

function savedArtifact<T extends Artifact>(items: T[] | undefined, cutoff?: string) {
  return items?.find(item => !cutoff || (item.created_at && Date.parse(item.created_at) <= Date.parse(cutoff)));
}

function PaperQuestionDrawer({ row, cutoff, documents, onClose }: {
  row: Question; cutoff?: string; documents: Map<string, string>; onClose: () => void;
}) {
  const path = `/api/governance/questions/${encodeURIComponent(row.id)}`;
  const [detail, setDetail] = useState<QuestionDetails>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<QualityKind>();
  const [confirmed, setConfirmed] = useState<QualityKind>();
  const [rerun, setRerun] = useState<Partial<Record<QualityKind, boolean>>>({});
  const [citation, setCitation] = useState<CitationSource | null>(null);
  const running = useRef(false);
  useEffect(() => {
    let active = true;
    void detailJson<QuestionDetails>(path).then(value => { if (active) setDetail(value); })
      .catch(reason => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [path]);

  const probe = savedArtifact(detail?.probe_history, rerun.probe ? undefined : cutoff);
  const qcRecord = savedArtifact(detail?.qc_history, rerun.qc ? undefined : cutoff);
  const qc = qcRecord && { ...qcRecord.result, ...qcRecord };
  const chunks = [...detail?.evidence_details?.flatMap(entry => entry.chunks || []) || [], ...qc?.qc_input_evidence || []];
  const evidence = sourcesFor(row, documents, chunks);
  const allowed = !!cutoff && !!detail && detail.stage !== "superseded";
  const qcAllowed = detail?.probe_status ? detail.probe_status === "probe_passed" : ["passed", "probe_passed"].includes(probe?.status || "");

  const run = async (kind: QualityKind) => {
    if (running.current || !allowed || kind === "qc" && !qcAllowed) return;
    running.current = true;
    setBusy(kind);
    setConfirmed(undefined);
    setError("");
    try {
      await postJson(`${path}/${kind}`);
      setRerun(previous => ({ ...previous, [kind]: true }));
      try {
        setDetail(await getJson<QuestionDetails>(path));
      } catch (reason) {
        setError(`运行已完成，读取结果失败：${errorMessage(reason)}`);
      }
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      running.current = false;
      setBusy(undefined);
    }
  };

  const tags = [category(row), subtype(row)].filter((value): value is string => Boolean(value));
  return <DrawerShell open onOpenChange={open => !open && onClose()} title={row.slot || "题目详情"} headerTags={tags} className="golden-paper-drawer">
    <div className="drawer-body">
      <Card><h3><IconLabel name="verify">问题</IconLabel></h3><p className="golden-full-question">{questionText(row)}</p></Card>
      <Card className="golden-reference"><h3><IconLabel name="doc">参考答案</IconLabel></h3>
        <CaseAnswer text={emphasizeValues(row.reference_answer || "—")} reference />
      </Card>
      <Card><h3><IconLabel name="cite">证据原文</IconLabel></h3>
        {evidence.length ? evidence.map(({ label, citation: source }, index) => <div className="golden-saved-source" key={index}>
          {label && (source.page_start != null ? <button type="button" className="text-button" onClick={() => setCitation(source)}>
            <IconLabel name="cite">{label}</IconLabel></button> : <strong>{label}</strong>)}
          {source.content_preview && answerMarkup(source.content_preview, "citation")}
        </div>) : <p className="muted">{row.test_category === "negative" ? "此题按资料边界核对。" : "暂无已定位证据。"}</p>}
      </Card>
      <Card className="golden-quality-card"><h3><IconLabel name="checks">质检过程</IconLabel></h3>
        {error && <p role="alert">{error}</p>}
        {!detail && !error && <LoadingSkeleton label="正在读取已保存的质检记录" />}
        {detail && <QualityProcess row={row} probe={probe} qc={qc} evidence={evidence} busy={busy}
          rerun={rerun} canRun={allowed} canRunQc={qcAllowed} onConfirm={setConfirmed} />}
      </Card>
    </div>
    <CitationDrawer citation={citation} onClose={() => setCitation(null)} />
    <ConfirmDialog open={!!confirmed} onOpenChange={open => !open && setConfirmed(undefined)}
      title={confirmed === "probe" ? "确认运行 Probe" : "确认运行 QC"}
      onConfirm={() => { if (confirmed) void run(confirmed); }}>
      <p>将重新校验当前题目，会调用模型并产生费用。</p><p>不会影响当前线上版本。</p>
    </ConfirmDialog>
  </DrawerShell>;
}

const qcCheckNames: Record<string, string> = {
  evidence_support: "证据支撑", answer_content: "参考答案内容", answerable: "题目可回答",
  clarity: "问法清晰", grounded: "答案有据", passed: "内容校验",
  checks_complete: "检查项齐全", scope_valid: "适用范围", safety_valid: "安全边界", prohibited_clear: "禁止项",
};

function QualityProcess({ row, probe, qc, evidence, rerun, busy, canRun, canRunQc, onConfirm }: {
  row: Question; probe?: Probe; qc?: Qc; evidence: Evidence[]; rerun: Partial<Record<QualityKind, boolean>>;
  busy?: QualityKind; canRun: boolean; canRunQc: boolean; onConfirm: (kind: QualityKind) => void;
}) {
  const probeDetails = probe?.probe_details;
  const result = probeResult({ ...probe, classification: probeDetails?.classification || probe?.classification, execution_status: probeDetails?.probe_execution_status });
  const expected = new Set(row.evidence?.flatMap(entry => entry.source_chunk_ids || []));
  const hits = probeDetails?.retrieval_trace?.final ?? probeDetails?.vector?.top_k;
  const rank = hits?.findIndex(hit => [hit.chunk_id, ...hit.matched_child_ids || []].some(id => id && expected.has(id)));
  const recall = row.test_category === "negative" && !expected.size ? "按资料边界核对" :
    rank == null || !expected.size ? "未记录" : rank < 0 ? "未命中" : `首个命中第 ${rank + 1} 位`;
  const exact = row.test_category === "negative" ? "不适用" : row.locations?.length ? "已定位" : "未记录";
  const steps = [
    ["硬校验", typeof row.validity === "boolean" ? row.validity ? "通过" : "未通过" : "未记录"],
    ["证据逐字定位", exact],
    ["检索召回实测", recall],
    ["结论", result ?? "未记录"],
  ];
  const checks = new Map(Object.entries({ ...qc?.content_validation, ...qc?.content_validation?.checks, ...qc?.checks })
    .filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
  if (typeof qc?.score === "number" && typeof qc.threshold === "number") checks.set(`分数达到 ${qc.threshold}`, qc.score >= qc.threshold);
  if (row.test_category === "ablation" && typeof qc?.ablation_valid === "boolean") checks.set("消融属性", qc.ablation_valid);
  const qcStatus = qc?.status === "qc_passed" || qc?.status === "passed" ? "通过" :
    qc?.status === "qc_failed" || qc?.status === "failed" ? "未通过" : "未记录";
  const text = (value: string) => presentationText(citationPlainText(value.replace(/(?:DOC-[\w-]+-)?\bC-\d+\b/g, id =>
    evidence.find(item => item.citation.document_id && id.startsWith(item.citation.document_id))?.label || "原质检引用片段")));

  return <div className="golden-quality-grid">
    <section className="golden-quality-panel">
      <header><h4><IconLabel name="search">Probe</IconLabel></h4><span className="muted">
        {result || "未记录"}{typeof probe?.score === "number" && ` · ${goldenScore(probe.score)} 分`}
      </span></header>
      <ol className="golden-probe-steps">{steps.map(([label, value]) => <li key={label}><strong>{label}</strong><span>{value}</span></li>)}</ol>
      {probe && <><p><strong>题目有效性</strong> {text(probe.question_validity_reason || probe.reason || "未记录")}</p>
        <p><strong>召回观察</strong> {text(probe.retrieval_observation || recall)}</p></>}
      {rerun.probe && probe?.created_at && <p className="muted">本次重跑 · {localShortTime(probe.created_at)}</p>}
      {canRun && <button type="button" className="secondary" disabled={!!busy} onClick={() => onConfirm("probe")}>{busy === "probe" ? "运行中…" : "运行 Probe"}</button>}
    </section>
    <section className="golden-quality-panel">
      <header><h4><IconLabel name="checks">QC</IconLabel></h4><span className="muted">
        {qcStatus}{typeof qc?.score === "number" && ` · ${goldenScore(qc.score)} 分`}
      </span></header>
      {checks.size > 0 ? <ul className="golden-qc-checks">{[...checks].map(([label, value]) => <li key={label}>
        <ResultMark value={value} yes="通过" no="未通过" />{qcCheckNames[label] || label.replaceAll("_", " ")}
      </li>)}</ul> : qc && <p className="muted">保存记录未提供分项判定。</p>}
      {qc?.reason && <p>{text(qc.reason)}</p>}
      {qc?.ablation_reason && row.test_category === "ablation" && <p>{text(qc.ablation_reason)}</p>}
      {!qc?.reason && !!qc?.issues?.length && <ul className="golden-qc-notes">{qc.issues.map((note, index) => <li key={index}>{text(note)}</li>)}</ul>}
      {rerun.qc && qc?.created_at && <p className="muted">本次重跑 · {localShortTime(qc.created_at)}</p>}
      {canRun && <button type="button" className="secondary" disabled={!!busy || !canRunQc}
        title={!canRunQc ? "Probe 通过后可运行 QC" : undefined} onClick={() => onConfirm("qc")}>{busy === "qc" ? "运行中…" : "运行 QC"}</button>}
    </section>
  </div>;
}
