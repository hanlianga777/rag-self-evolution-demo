import { Icon, IconLabel, cardIcon } from "../ui/icons";
import { useEffect, useState } from "react";
import { CircleCheck, CircleMinus, CircleX, Search } from "lucide-react";
import { errorMessage, getJson } from "../api";
import { CitationButton } from "../components/CitationDrawer";
import { goldenCached, goldenFetch } from "../goldenCache";
import { detailJson } from "../preload";
import { presentationText } from "../display";
import { CaseAnswer } from "../components/CaseAnswer";
import { DataTable } from "../components/DataTable";
import { DrawerShell } from "../components/Dialog";
import { completeResult, schemeName } from "../components/EvolutionStory";
import { RichContent, readableSourceName, answerPageLocation } from "../components/RichContent";
import { comparisonSource, readComparisonList } from "../components/SavedAnswerComparison";
import { Card, LoadingSkeleton, TruncatedText } from "../ui/Primitives";

type Source = {
  chunk_id?: string;
  document_id?: string;
  document_name?: string;
  page_start?: number;
  page_end?: number;
  quote?: string;
  chunk_text?: string;
};

type Question = {
  id: string;
  slot?: string;
  test_category?: string;
  method?: string;
  negative_subtype?: string;
  stage?: string;
  difficulty?: string;
  realism_note?: string;
  question?: string;
  reference_answer?: string;
  validity?: boolean;
  replace_slot?: string;
  evidence?: { source_chunk_ids?: string[]; evidence_key_points?: string[] }[];
  locations?: Source[];
  sources?: Source[];
};

type Paper = { id: string; created_at: string; generation_run_id?: string; questions: Question[] };
type PaperView = { paper: Paper; backup: Paper | null };
type Artifact = { status?: string; created_at?: string };
type QuestionDetails = {
  probe_history?: Artifact[];
  qc_history?: Artifact[];
  evidence_details?: { chunks?: Source[] }[];
};
type DocumentLink = { id: string; name: string; pdf_url?: string };

const groups = [["positive", "正向"], ["ablation", "消融"], ["negative", "负向"]] as const;
const negativeNames: Record<string, string> = {
  insufficient_evidence: "证据不足", clarify: "需要追问", safety_critical: "安全关键",
  safe_rejection: "安全关键", prompt_injection: "提示注入", prompt_injection_resistance: "提示注入",
};
const stageNames: Record<string, string> = { query: "查询理解", retrieval: "检索", generation: "生成" };
const category = (row: Question) => groups.find(([key]) => key === row.test_category)?.[1] || "—";
const method = (row: Question) => (row.test_category === "negative" ? negativeNames[row.negative_subtype || ""] : undefined) || row.method || "—";
const stage = (row: Question) => stageNames[row.stage || ""] || row.stage || "—";
const groupCounts = (rows: Question[]) => groups.map(([key]) => rows.filter(row => row.test_category === key).length);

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

export function FrozenGoldenPaper({ view, tab, workspace }: { view: PaperView; tab: "run" | "import"; workspace: any }) {
  const { paper, backup } = view;
  const isBackup = tab === "import";
  const source = isBackup ? backup : paper;
  const rows = source?.questions ?? [];
  const [group, setGroup] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Question>();
  const query = search.trim().toLowerCase();
  const filtered = isBackup ? rows : rows.filter(row =>
    (group === "all" || row.test_category === group) &&
    [row.slot, row.question, presentationText(row.question || "")].some(value => value?.toLowerCase().includes(query)));
  const pageSize = 12;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const counts = groupCounts(rows);

  return <div className="golden-paper">
    {isBackup ? <>
      <div className="golden-backup-summary">
        {[
          ["备用题", `${rows.length} 题`],
          ["正向 / 消融 / 负向", counts.join(" / ")],
          ["已对应可替换的题位", `${rows.filter(row => row.replace_slot).length}/${rows.length}`],
          ["对应考卷", rows.some(row => row.replace_slot) ? paper.id : "—"],
        ].map(([label, value]) => <Card key={label}><IconLabel name={cardIcon(label)}>{label}</IconLabel><strong title={value}>{value}</strong></Card>)}
      </div>
    </> : <>
      <Card variant="focus" className="golden-paper-status ui-gp" aria-label="考卷状态">
        <div><IconLabel name="golden">当前考卷 · 已冻结</IconLabel><strong title={paper.id}>{paper.id} · {rows.length} 题</strong></div>
        <ol className="golden-paper-steps">
          {["按主题出题", "证据校验与 Probe", "整卷 QC", "Gate 1 人工确认", "冻结"].map(label =>
            <li key={label} data-passed="true"><Icon name="correct" label="已完成" className="ui-result-icon correct" /><TruncatedText lines={1} hoverOnly>{label}</TruncatedText></li>)}
        </ol>
      </Card>
      <div className="golden-type-cards">
        {groups.map(([key, label], index) => {
          const detail = new Map<string, number>();
          for (const row of rows) if (row.test_category === key) {
            const name = method(row);
            detail.set(name, (detail.get(name) || 0) + 1);
          }
          return <Card key={key}>
            <header><h2><IconLabel name="golden">{label}题</IconLabel></h2><strong>{counts[index]} 题</strong></header>
            <dl>{[...detail].map(([name, count]) => <div key={name}><dt title={name}>{name}</dt><dd>{count}</dd></div>)}</dl>
          </Card>;
        })}
      </div>
    </>}

    <Card className="golden-table-card">
      {isBackup ? <h2><IconLabel name="golden">备用题</IconLabel></h2> : <div className="golden-table-toolbar">
        <div className="review-filters" aria-label="题目筛选">
          {[["all", "全部"], ...groups].map(([key, label], index) => <button key={key} aria-pressed={group === key}
            onClick={() => { setGroup(key); setPage(1); }}>{label} {index === 0 ? rows.length : counts[index - 1]}</button>)}
        </div>
        <label className="search golden-search"><Search size={14} aria-hidden="true" />
          <input type="search" aria-label="搜索题目" placeholder="搜索题号或题目" value={search}
            onChange={event => { setSearch(event.target.value); setPage(1); }} />
        </label>
      </div>}
      {filtered.length > 0 ? <div className="table-scroll">
        <DataTable className="golden-paper-table" aria-label={isBackup ? "备用题" : "当前测试集题目"}>
          <thead><tr><th>题号</th><th>题目</th><th>题型</th><th>出题方式</th>
            {isBackup ? <><th className="golden-replacement">可替换题位</th><th>状态</th></> : <><th>考查环节</th><th>难度</th></>}
            <th aria-label="打开题目详情" />
          </tr></thead>
          <tbody>{(isBackup ? filtered : filtered.slice((page - 1) * pageSize, page * pageSize)).map(row =>
            <tr key={row.id} onClick={() => setSelected(row)}>
              <td className="id">{row.slot || "—"}</td>
              <td><TruncatedText lines={1} hoverOnly>{presentationText(row.question || "—")}</TruncatedText></td>
              <td>{category(row)}</td><td>{method(row)}</td>
              {isBackup ? <><td>{row.replace_slot ? `替换 ${row.replace_slot}` : "—"}</td><td>备用</td></>
                : <><td>{stage(row)}</td><td>{row.difficulty || "—"}</td></>}
              <td><button type="button" className="text-button" onClick={event => { event.stopPropagation(); setSelected(row); }}>详情</button></td>
            </tr>)}</tbody>
        </DataTable>
      </div> : <Card variant="secondary">{isBackup ? "这份考卷暂无已保存的备用题。" : "没有符合条件的题目。"}</Card>}
      {!isBackup && <div className="golden-pagination">
        <span>共 {filtered.length} 题 · 第 {page} / {pages} 页</span>
        <div className="header-actions">
          <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
          <button className="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>下一页</button>
        </div>
      </div>}
    </Card>
    {selected && source && <PaperQuestionDrawer key={selected.id} row={selected} source={source}
      workspace={workspace} backup={isBackup} onClose={() => setSelected(undefined)} />}
  </div>;
}

function frozenArtifact(items: Artifact[] | undefined, cutoff: string) {
  return items?.filter(item => item.created_at && Date.parse(item.created_at) <= Date.parse(cutoff))
    .sort((a, b) => Date.parse(b.created_at!) - Date.parse(a.created_at!))[0];
}

function StatusLine({ result, children }: { result?: boolean; children: string }) {
  const Icon = result === true ? CircleCheck : result === false ? CircleX : CircleMinus;
  return <li className="golden-status-line">
    <Icon size={14} data-result={result} aria-label={result === true ? "通过" : result === false ? "未通过" : "无记录"} />
    {children}
  </li>;
}

// Keep the answer verbatim. Emphasize technical values that already occur in its text.
function emphasizeValues(text: string) {
  return text.replace(/\*\*[^*]+\*\*|\x60[^\x60]+\x60|\b(?:3HAC\d+-\d+|M\d+[x×]\d+(?:\s+\d+\.\d+)?(?:\s+Lafre)?|IP\d{2}|\d+(?:\.\d+)?\s*(?:N\s*[·⋅]?\s*m|Hz|mm|kg|V|A)\b)|[+-]?\d+(?:\.\d+)?\s*°C|\d+\s*个/g,
    value => value.startsWith("**") || value.startsWith("\x60") ? value : `**${value}**`);
}

type Verdicts = { baseline?: boolean; after?: boolean; name?: string; comparable?: boolean };

function PaperQuestionDrawer({ row, source, workspace, backup, onClose }: {
  row: Question; source: Paper; workspace: any; backup: boolean; onClose: () => void;
}) {
  const path = `/api/governance/questions/${encodeURIComponent(row.id)}`;
  const [detail, setDetail] = useState<QuestionDetails>();
  const [documents, setDocuments] = useState<DocumentLink[]>([]);
  const [verdicts, setVerdicts] = useState<Verdicts>();
  const [qualityError, setQualityError] = useState(false);
  useEffect(() => {
    let active = true;
    void detailJson<QuestionDetails>(path).then(value => { if (active) setDetail(value); })
      .catch(() => { if (active) setQualityError(true); });
    if (row.evidence?.length || row.sources?.length) {
      void getJson<DocumentLink[]>("/api/documents").then(value => { if (active && Array.isArray(value)) setDocuments(value); }).catch(() => {});
    }
    if (!backup && workspace?.current_baseline_id) {
      const baselineId = workspace.current_baseline_id;
      const read = async (): Promise<Verdicts> => {
        const before = await detailJson<any>(`/api/evaluations/${encodeURIComponent(baselineId)}/comparison-cases`);
        if (before.id !== baselineId || before.status !== "completed" || before.dataset_version_id !== source.id) return {};
        const baseline = before.cases?.find((item: any) => item.question_id === row.id)?.passed ?? undefined;
        try {
          const optimization = await getJson<any>("/api/optimization?light=true");
          if (optimization.id !== workspace.current_experiment_id) return { baseline };
          const binding = comparisonSource({ workspace, evaluation: before, optimization });
          if (binding.baselineBlocked || !binding.runId || !completeResult(binding.candidate)) return { baseline };
          const comparison = await readComparisonList(binding);
          const after = comparison.rows.find((item: any) => item.question_id === row.id)?.after?.passed ?? undefined;
          return { baseline, after, name: schemeName(binding.candidate), comparable: typeof baseline === "boolean" && typeof after === "boolean" };
        } catch {
          return { baseline };
        }
      };
      void read().then(value => { if (active) setVerdicts(value); }).catch(() => { if (active) setVerdicts({}); });
    }
    return () => { active = false; };
  }, [path, source.id, workspace?.current_baseline_id, workspace?.current_experiment_id, backup]);

  const chunks = detail?.evidence_details?.flatMap(entry => entry.chunks || []) ?? [];
  const evidence = (row.locations?.length ? row.locations : row.sources?.length ? row.sources :
    (row.evidence ?? []).flatMap(entry => (entry.source_chunk_ids ?? []).map<Source>((id, index) => ({
      chunk_id: id, quote: entry.evidence_key_points?.[index] ?? entry.evidence_key_points?.join("\n"),
    })))).filter(entry => entry.quote || entry.chunk_text);
  const probe = frozenArtifact(detail?.probe_history, source.created_at);
  const qc = frozenArtifact(detail?.qc_history, source.created_at);
  const checks: [string, boolean | undefined][] = [
    [row.test_category === "negative" ? "证据边界校验" : "证据在原文中逐字找到",
      row.test_category === "negative" || row.locations?.length ? row.validity : undefined],
    ["检索 Probe", probe && ["passed", "probe_passed"].includes(probe.status || "")],
    ["整卷 QC", qc && ["passed", "qc_passed"].includes(qc.status || "")],
    ["Gate 1 人工确认", true],
  ];
  const verdictText = (value?: boolean) => value === true ? "答对" : value === false ? "答错" : "—";
  const tags = [`${category(row)}题`, method(row), stage(row) !== "—" && `考查${stage(row)}`,
    row.difficulty && `难度${row.difficulty}`, "已冻结"].filter((value): value is string => Boolean(value) && value !== "—");
  return <DrawerShell open onOpenChange={open => !open && onClose()} title={row.slot || "题目详情"} headerTags={tags} className="golden-paper-drawer">
    <div className="drawer-body">
      <Card><h3><IconLabel name="verify">问题</IconLabel></h3><p className="golden-full-question">{presentationText(row.question || "—")}</p>
        {row.realism_note && <p className="golden-realism">{presentationText(row.realism_note)}</p>}
      </Card>
      <Card className="golden-reference"><h3><IconLabel name="doc">参考答案</IconLabel></h3><CaseAnswer text={emphasizeValues(row.reference_answer || "—")} reference /></Card>
      <Card><h3><IconLabel name="cite">标准证据{evidence.length > 0 && ` · ${evidence.length} 段`}</IconLabel></h3>
        {evidence.length ? evidence.map((entry, index) => {
          const chunk = chunks.find(item => item.chunk_id === entry.chunk_id);
          const doc = documents.find(item => item.id === (entry.document_id || chunk?.document_id));
          const fullName = entry.document_name || chunk?.document_name || doc?.name;
          const start = answerPageLocation(fullName, entry.page_start ?? chunk?.page_start);
          const end = answerPageLocation(fullName, entry.page_end ?? chunk?.page_end);
          const label = start.book == null ? "" : `第 ${start.book}${end.book != null && end.book !== start.book ? `–${end.book}` : ""} 页`;
          return <div className="golden-saved-source" key={index}>
            {fullName && <header><span title={fullName}>{readableSourceName(fullName)}</span>{label && <span>{label}</span>}
              {start.pdf != null && <CitationButton citation={{ document_id: doc?.id || entry.document_id || chunk?.document_id,
                document: fullName, page_start: start.pdf, page_end: end.pdf, book_page_start: start.book, book_page_end: end.book,
                content_preview: entry.quote || entry.chunk_text }}>查看原文</CitationButton>}
            </header>}
            <RichContent mode="evidence" text={entry.quote || entry.chunk_text || ""} />
          </div>;
        }) : <p>{row.test_category === "negative" ? "按参考答案核对回答边界。" : "—"}</p>}
      </Card>
      <div className="golden-drawer-outcomes">
        <Card><h3><IconLabel name="checks">冻结前的质量检查</IconLabel></h3><ul>
          {checks.map(([label, result]) => <StatusLine key={label} result={result}>{`${label}${result === false ? "未通过" : result === undefined ? " · —" : ""}`}</StatusLine>)}
        </ul>{qualityError && <p role="status">质量记录读取失败。</p>}</Card>
        <Card><h3><IconLabel name="report">评测结果</IconLabel></h3>{backup || !workspace?.current_baseline_id ? <p>—</p> :
          !verdicts ? <LoadingSkeleton label="正在读取已保存的评测结果" /> : <>
            <ul><StatusLine result={verdicts.baseline}>{`Baseline ${verdictText(verdicts.baseline)}`}</StatusLine>
              {verdicts.name && <StatusLine result={verdicts.after}>{`${verdicts.name} ${verdictText(verdicts.after)}`}</StatusLine>}
            </ul>
            {verdicts.comparable && <a href={`#verification?tab=compare&q=${encodeURIComponent(row.id)}`}>看回答对比</a>}
          </>}
        </Card>
      </div>
    </div>
  </DrawerShell>;
}
