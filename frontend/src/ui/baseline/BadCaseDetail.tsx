import { IconLabel } from "../icons";
import { useEffect, useState } from "react";
import { ArrowRight, CircleCheck, CircleX } from "lucide-react";
import { getJson } from "../../api";
import { CaseAnswer } from "../../components/CaseAnswer";
import { businessVerdict } from "../../components/EvaluationDiagnosis";
import { completeResult, recommendationOf, schemeName } from "../../components/EvolutionStory";
import { judgePresentation } from "../../components/judgePresentation";
import { baselineFaultTitle } from "../../components/ProductDiagnostics";
import { RUBRIC_NAMES } from "../../components/comparisonData";
import { keyClaims, type ClaimCoverage } from "./evidenceRanks";

type Row = Record<string, any>;
const roles: Record<string, string> = { required: "必需", condition: "条件", equivalent: "等价来源" };

function savedRoot({ fault, claims, topK }: { fault: Row; claims: ClaimCoverage[]; topK?: number }) {
  const claim = keyClaims(claims, fault.code)[0];
  if (!claim) return { text: fault.reason || baselineFaultTitle(fault), chain: [] };
  const { candidates, reranked, final } = claim;
  const candidate = typeof candidates === "number" ? `候选池第 ${candidates} 位` : candidates === "未进入" ? "候选池未命中" : "候选池位置待确认";
  const rerank = typeof reranked === "number" ? `Rerank 第 ${reranked} 位` : reranked === "未进入" ? "Rerank 后未出现" : "Rerank 位置待确认";
  const cutoff = typeof reranked === "number" && typeof topK === "number" && reranked > topK && final === "未进入";
  const delivery = typeof final === "number" ? `交给模型 · 第 ${final} 位` : cutoff ? `超出 Top-K ${topK}` : final === "未进入" ? "未交给模型" : "交付待确认";
  const reason = fault.code === "recall" && candidates === "未进入" && final === "未进入"
    ? `候选池里没有「${claim.claim}」所需的证据。`
    : fault.code === "ranking" && typeof candidates === "number" && final === "未进入"
      ? `「${claim.claim}」的证据在${candidate}，${rerank}${cutoff ? `，超出 Top-K ${topK}` : ""}，没有交给模型。`
      : fault.reason || baselineFaultTitle(fault);
  return { text: reason, chain: [candidate, rerank, delivery] };
}

function LaterAnswer({ item, claims, run, experiment }: { item: Row; claims: ClaimCoverage[]; run: Row; experiment?: Row }) {
  const candidate = experiment?.baseline_run_id === run.id
    ? experiment?.candidates?.find((row: Row) => row.id === recommendationOf(experiment).recommended_candidate)
    : undefined;
  const result = completeResult(candidate);
  const id = item.question_id;
  const fixed = Array.isArray(result?.all_fixed_question_ids) && result.all_fixed_question_ids.includes(id);
  const remaining = Array.isArray(result?.continued_failure_question_ids) && result.continued_failure_question_ids.includes(id);
  const afterRun = fixed ? result?.evaluation_run_id : undefined;
  const path = afterRun ? `/api/evaluations/${encodeURIComponent(afterRun)}/cases/${encodeURIComponent(id)}?include_claim_coverage=true` : "";
  const [saved, setSaved] = useState<{ path: string; detail?: Row }>();
  useEffect(() => {
    if (!path) return;
    let current = true;
    void getJson<Row>(path).then(detail => {
      if (current) setSaved({ path, detail });
    }).catch(() => { if (current) setSaved({ path }); });
    return () => { current = false; };
  }, [path]);

  const detail = saved?.path === path ? saved.detail : undefined;
  const sameCase = detail?.dataset_version_id === run.dataset_version_id && detail?.case?.question_id === id;
  const repaired = sameCase && detail?.status === "completed" && businessVerdict(detail.case) === "PASS";
  const after: ClaimCoverage[] = repaired ? detail?.claim_coverage || [] : [];
  const newEvidence = claims.filter(claim => claim.final === "未进入").map(claim =>
    after.find(row => row.claim_id === claim.claim_id && typeof row.final === "number")).find(Boolean);
  const beforeTopK = run.config?.top_k, afterTopK = candidate?.config?.top_k;
  const config = Number.isFinite(beforeTopK) && Number.isFinite(afterTopK) && beforeTopK !== afterTopK
    ? `Top-K 从 ${beforeTopK} 调到 ${afterTopK}${newEvidence ? "，" : "。"}` : "";
  const proof = newEvidence ? `原来缺失的「${newEvidence.claim}」交给了模型（第 ${newEvidence.final} 位）。` : "";
  const summary = repaired ? `${schemeName(candidate)} 已答对这道题。${config}${proof}`
    : remaining ? `${schemeName(candidate)} 仍未答对这道题。`
    : fixed && saved?.path !== path && path ? "正在核对后续方案保存的回答。"
    : fixed ? "后续方案标记已修好，单题结果待确认。" : "暂无可核对的后续修复记录。";
  const link = repaired || remaining;
  return <section className={`baseline-card bad-case-repair${link ? "" : " baseline-empty"}`}>
    {repaired && <CircleCheck size={16} className="gate-pass" aria-hidden="true"/>}
    <span>{summary}</span>
    {link && <a href={`#verification?tab=compare&q=${encodeURIComponent(id)}`}>看回答对比</a>}
  </section>;
}

export function BadCaseDetail({ item, question, run, experiment }: { item: Row; question: Row; run: Row; experiment?: Row }) {
  const fault = item.bad_case_fault || {};
  const claims: ClaimCoverage[] = fault.claim_coverage || [];
  const root = savedRoot({ fault, claims, topK: run.config?.top_k });
  const summary = judgePresentation(item, question);
  const result = item.evaluation_outcome?.rubric_scores || {};
  const scores = ["correctness", "faithfulness", "completeness"].filter(key => Number.isFinite(result[key]));
  const final = item.programmatic_metrics?.retrieval_trace?.final ?? item.retrieved_chunks;
  return <div className="bad-case-drawer-layout">
    <section className="baseline-card">
      <h3><IconLabel name="verify">问题</IconLabel></h3><CaseAnswer text={item.question || question.question || "题目未记录"}/>
    </section>
    <section className="baseline-highlight">
      <h3><IconLabel name="search">根因</IconLabel></h3><p>{root.text}</p>
      {root.chain.length > 0 && <ol className="bad-case-chain" aria-label="证据链路">{root.chain.map((step, index) =>
        <li key={step}>{index > 0 && <ArrowRight size={12} aria-hidden="true"/>}<span>{step}</span></li>)}</ol>}
    </section>
    {claims.length > 0 ? <section className="baseline-card">
      <h3><IconLabel name="cite">答对这道题需要的事实</IconLabel></h3>
      <table className="bad-case-facts"><thead><tr><th>事实</th><th>作用</th><th>是否交给模型</th></tr></thead>
        <tbody>{claims.map(claim => <tr key={claim.claim_id}>
          <td>{claim.claim}</td><td>{roles[claim.role || ""] || "未记录"}</td>
          <td>{typeof claim.final === "number" ? <span><CircleCheck size={14} className="gate-pass" aria-hidden="true"/>已交付 · 第 {claim.final} 位</span>
            : claim.final === "未进入" ? <span><CircleX size={14} className="gate-fail" aria-hidden="true"/>没有</span> : "待确认"}</td>
        </tr>)}</tbody>
      </table>
    </section> : <p className="baseline-empty">暂无保存的证据角色记录。</p>}
    <section className="baseline-card bad-case-answer-grid">
      <div><h3><IconLabel name="baseline">Baseline 的回答</IconLabel></h3><div className="bad-case-saved-answer" role="region" tabIndex={0} aria-label="Baseline 的回答">
        <CaseAnswer text={item.model_answer || "回答未记录"} final={Array.isArray(final) ? final : []}/>
      </div></div>
      <div><h3><IconLabel name="checks">判分</IconLabel></h3>
        {scores.length > 0 && <dl>{scores.map(key => <div key={key}><dt>{RUBRIC_NAMES[key]}</dt><dd>{result[key]}</dd></div>)}</dl>}
        <p>{summary.text}</p>
      </div>
    </section>
    {experiment && <LaterAnswer key={item.question_id} item={item} claims={claims} run={run} experiment={experiment}/>}
  </div>;
}
