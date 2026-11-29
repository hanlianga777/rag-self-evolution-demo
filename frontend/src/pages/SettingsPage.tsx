import { PageShell } from "../components/PageShell";
import { useEffect, useState } from "react";
import { errorMessage, postJson } from "../api";
import { LoadingSkeleton, Section, ParamChip, Card } from "../ui/Primitives";
import { pipelineCached, pipelineFetch, pipelineIdentity, invalidatePipeline } from "../pipelineCache";
import { DrawerShell } from "../components/Dialog";
import { searchSpaceHelp } from "../components/PipelineFields";
import { DataTable } from "../components/DataTable";
import { schemeName } from "../components/EvolutionStory";
import { displayText } from "../display";

import { ParamGrid, type ParamGroup } from "../ui/settings/ParamGrid";
import { HoverCard } from "../ui/HoverCard";
import { Icon } from "../ui/icons";
import { diffParams } from "../presentation/format";
import { parameterLabel, parameterValue, parameterGroups, parameterDescriptions } from "../ui/settings/parameters";

function startDraft(value: any, useSaved = true) {
  const saved = useSaved && !value?.draft_stale && value?.config_draft?.config;
  const baseline = value?.baseline_config || value?.baseline_defaults || value?.config;
  const online = value?.active_version && (value.active_version.config || value.config);
  const config = { ...value?.baseline_defaults, ...(saved || { ...baseline, ...online }) };
  if (config.hybrid_search === false) delete config.hybrid_alpha;
  return Object.fromEntries(Object.keys(value?.search_space || {}).filter(key => config[key] !== undefined).map(key => [key, config[key]]));
}

export function SettingsPage({ data }: { data: any }) {
  const identity = pipelineIdentity(data);
  const [record, setRecord] = useState<any>(() => ({ identity, value: pipelineCached(identity) }));
  const pipeline = record.identity === identity ? record.value : pipelineCached(identity);
  const [draft, setDraft] = useState<Record<string, any>>(() => startDraft(pipeline));
  const [spaceOpen, setSpaceOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { let cancelled = false; const cached = pipelineCached(identity); setRecord({ identity, value: cached }); setDraft(startDraft(cached)); void pipelineFetch(identity).then(value => { if (!cancelled && (!cached || cached.data_version !== value.data_version)) { setRecord({ identity, value }); setDraft(startDraft(value)); } }).catch(reason => { if (!cancelled) setError(errorMessage(reason)); }); return () => { cancelled = true; }; }, [identity]);
  const baseline = pipeline?.baseline_config || {};
  const base = startDraft(pipeline, false);
  const initialDraft = startDraft(pipeline);
  const contract = pipeline?.search_space || {};
  const active = pipeline?.active_version;
  const snapshot = active?.snapshot;
  const onlineConfig = active ? active.config || pipeline.config || {} : {};
  const onlineName = active?.provenance === "bootstrap" ? "Baseline" : snapshot?.candidate_id ? schemeName(null, snapshot.candidate_id, false) : null;
  const changed = Object.keys(contract).filter(key => draft[key] !== base[key]);
  const edited = Object.keys(contract).filter(key => draft[key] !== initialDraft[key]);
  const groups: ParamGroup[] = Object.entries(parameterGroups).map(([name, keys]) => ({
    name,
    items: keys.filter(key => contract[key]).map(key => {
      const rule = contract[key];
      const values = rule.allowed as unknown[];
      const ordered = ["query_rewrite", "hyde"].includes(key) && values[0] === true ? [...values].reverse() : values;
      return {
        key, label: parameterLabel(key),
        note: [searchSpaceHelp(key, rule), key === "retrieval_max_tokens" && "生成前会按这个上限检查上下文容量；选不限时不检查。"].filter(Boolean).join(" "),
        options: ordered.map(value => ({
          value, label: parameterValue(key, value),
          disabled: key === "top_k" && typeof draft.candidate_k === "number" && Number(value) > draft.candidate_k,
        })),
        value: draft[key], baseline: baseline[key], online: onlineConfig[key],
        disabled: busy || key === "hybrid_alpha" && !draft.hybrid_search, changed: changed.includes(key), edited: edited.includes(key),
      };
    }),
  })).filter(group => group.items.length);
  const parameterRows = groups.flatMap(group => group.items).map(({ key, label, options }) => ({
    key, label, options, before: parameterValue(key, baseline[key]), online: parameterValue(key, onlineConfig[key]),
  }));
  const showBaseline = parameterRows.some(row => row.before !== "—");
  const showOnline = parameterRows.some(row => row.online !== "—");
  const index = pipeline?.index || {}, knowledge = index.knowledge_config || {};
  const dimension = index.dimension ?? knowledge.dimension;
  const facts = [
    ["版面解析", "parse", knowledge.parser ? [knowledge.parser, knowledge.parser_mode].filter(Boolean).join(" ") : data.documents?.[0]?.parser],
    ["分块", "chunk", knowledge.parent_tokens != null && knowledge.child_tokens != null && knowledge.overlap_tokens != null
      ? `Parent ${knowledge.parent_tokens} / Child ${knowledge.child_tokens} / 重叠 ${knowledge.overlap_tokens}`
      : knowledge.chunk_strategy || data.documents?.[0]?.chunk_strategy],
    ["Embedding", "model", (knowledge.embedding_model || index.embedding_model) && `${knowledge.embedding_model || index.embedding_model}${dimension != null ? ` · ${dimension} 维` : ""}`],
    ["Rerank", "rerank", knowledge.rerank_model],
    ["生成", "model", pipeline?.frozen_models?.generation],
    ["Judge", "checks", pipeline?.frozen_models?.judge],
    ["索引", "data", index.vector_index?.startsWith("FAISS") ? "FAISS + BM25" : index.vector_index],
    ["Temperature", "pipeline", pipeline?.fixed_parameters?.temperature != null ? `${pipeline.fixed_parameters.temperature}，固定` : null],
  ] as const;
  const change = (key: string, value: any) => {
    setDraft(previous => {
      if (previous[key] === value) return previous;
      const next = { ...previous, [key]: value };
      if (key === "hybrid_search") {
        if (!value) delete next.hybrid_alpha;
        else next.hybrid_alpha = initialDraft.hybrid_alpha ?? base.hybrid_alpha ?? baseline.hybrid_alpha
          ?? pipeline?.baseline_defaults?.hybrid_alpha ?? contract.hybrid_alpha?.allowed[0];
      }
      return next;
    });
  };
  const save = async (discard = false) => {
    setBusy(true); setError("");
    try { await postJson("/api/pipeline/draft", { config: discard ? null : draft, identity: pipeline.draft_identity }); invalidatePipeline(); const value = await pipelineFetch(identity); setRecord({ identity, value }); setDraft(startDraft(value)); }
    catch (reason) { setError(errorMessage(reason)); } finally { setBusy(false); }
  };
  return <PageShell className="page settings-page" page="settings" actions={<button className="secondary" onClick={() => setSpaceOpen(true)}>参数说明</button>}>
    {error && <p className="error-notice" role="alert">{error}</p>}
    {!pipeline && !error ? <LoadingSkeleton label="正在读取 Pipeline 配置" /> : <>
    <Section title="技术选型" action={<span className="muted">固定，不参与调参</span>}>
      <dl className="frozen-facts">{facts.map(([name, icon, value]) => {
        const text = value ? displayText(value) : "未记录";
        return <div key={name}><dt><Icon name={icon} />{name}</dt><dd title={value ? text : undefined}>{text}</dd></div>;
      })}</dl>
    </Section>
    <Section title="Agent 可调参数" action={<span className="muted">{parameterRows.length} 项</span>}>
      {!pipeline?.baseline_config && <p className="muted">新 Baseline 待评测，草稿从默认配置起步。</p>}
      {pipeline?.draft_stale && <p className="error-notice">已保存草稿的基准已变化，请重新核对并保存。</p>}
      {groups.length ? <ParamGrid groups={groups} onChange={change} legend={{
        baseline: pipeline?.baseline_config ? "Baseline 起点" : undefined,
        online: active ? ["当前线上", onlineName].filter(Boolean).join(" · ") : undefined,
      }} /> : <Card variant="secondary">暂无可调参数记录。</Card>}
      {(changed.length > 0 || pipeline?.config_draft) && <div className="pipeline-draft-actions">
        <span role="status">{changed.length} 项已修改{pipeline?.config_draft && !pipeline.draft_stale && !edited.length ? " · 配置草稿已保存" : ""}</span>
        <div className="pipeline-draft-chips">{diffParams(base, draft).filter(({key}) => changed.includes(key)).map(({key, before, after}) => <ParamChip key={key} label={parameterLabel(key)} from={parameterValue(key, before)} to={parameterValue(key, after)} />)}</div>
        <HoverCard content="保存后需运行新的 Baseline 才会成为评测基线。Candidate 使用独立实验配置。"><span tabIndex={0} aria-label="草稿生效说明">ⓘ</span></HoverCard>
        <button className="secondary ui-btn-danger" disabled={busy} onClick={() => void save(true)}>放弃修改</button><button className="primary" disabled={busy || !edited.length} onClick={() => void save()}>保存草稿</button>
      </div>}
    </Section>

    </>}
    <DrawerShell open={spaceOpen} onOpenChange={setSpaceOpen} title="参数说明" titleIcon="pipeline" headerTags={[]} className="parameter-space-drawer">
      <div className="drawer-body">
        {!pipeline && !error ? <LoadingSkeleton label="正在读取参数说明" /> : groups.length ? (
          <Card className="parameter-explainer">
            <DataTable className="search-space-table">
              <thead><tr><th>参数</th><th>作用</th><th>可选值</th>{showBaseline && <th>Baseline</th>}{showOnline && <th>线上</th>}</tr></thead>
              <tbody>{parameterRows.map(({ key, label, options, before, online }) => (
                <tr key={key}>
                  <td><strong>{label}</strong></td>
                  <td>{parameterDescriptions[key]}</td>
                  <td>{options.map(option => option.label).join(" / ")}</td>
                  {showBaseline && <td className="muted">{before}</td>}
                  {showOnline && <td className={before !== "—" && online !== "—" && before !== online ? "parameter-changed" : undefined}>{online}</td>}
                </tr>
              ))}</tbody>
            </DataTable>
          </Card>
        ) : <Card variant="secondary">暂无参数说明。</Card>}
      </div>
    </DrawerShell>
  </PageShell>;
}
