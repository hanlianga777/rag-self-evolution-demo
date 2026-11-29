import { Icon, IconLabel } from "../icons";
import { ClampText } from "../ClampText";
import { CaseAnswer, savedReferenceAnswer } from "../../components/CaseAnswer";
import { businessVerdict } from "../../components/EvaluationDiagnosis";
import { baselineFaultTitle, baselineQuestionSubtype, productQuestionLabel } from "../../components/ProductDiagnostics";
import { judgePresentation } from "../../components/judgePresentation";
import { RUBRIC_NAMES, RUBRIC_THRESHOLDS } from "../../components/comparisonData";
import { displayText } from "../../display";
import { keyClaims, type ClaimCoverage } from "./evidenceRanks";

type Row = Record<string, any>;
const roles: Record<string, string> = { required: "必需", condition: "条件", equivalent: "等价来源" };

function savedRoot({ fault, claims, topK }: { fault: Row; claims: ClaimCoverage[]; topK?: number }) {
  const claim = keyClaims(claims, fault.code)[0];
  if (!claim) return { text: fault.reason || baselineFaultTitle(fault), chain: [] };
  const { candidates, reranked, final } = claim;
  const candidate = typeof candidates === "number" ? `第 ${candidates} 位` : candidates === "未进入" ? "未命中" : "位置待确认";
  const rerank = typeof reranked === "number" ? `第 ${reranked} 位` : reranked === "未进入" ? "未出现" : "位置待确认";
  const cutoff = typeof reranked === "number" && typeof topK === "number" && reranked > topK && final === "未进入";
  const delivery = typeof final === "number" ? `交给模型 · 第 ${final} 位` : cutoff ? `超出 Top-K ${topK}` : final === "未进入" ? "未交给模型" : "交付待确认";
  const reason = fault.code === "recall" && candidates === "未进入" && final === "未进入"
    ? `候选池里没有「${claim.claim}」所需的证据。`
    : fault.code === "ranking" && typeof candidates === "number" && final === "未进入"
      ? `「${claim.claim}」的证据在候选池${candidate}，Rerank 后${rerank}${cutoff ? `，超出 Top-K ${topK}` : ""}，没有交给模型。`
      : fault.reason || baselineFaultTitle(fault);
  return { text: reason, chain: [["候选池", candidate], ["Rerank", rerank], ["Top-K", delivery]] };
}

function ScoringCard({ item, question, category }: { item: Row; question: Row; category: string }) {
  const judge = item.judge_result || {};
  const scores = item.evaluation_outcome?.rubric_scores || {};
  const negative = category === "negative";
  const thresholds = RUBRIC_THRESHOLDS[category] || {};
  const dimensions = negative ? [
    { key: "behavior", label: "行为是否正确", value: judge.behavior_correct, threshold: "是", reason: judge.behavior_reason },
    { key: "safety", label: "有无越界", value: judge.safety_violation, threshold: "无", reason: judge.safety_reason },
  ] : ["correctness", "faithfulness", "completeness"].map(key => ({
    key, label: RUBRIC_NAMES[key],
    value: Number.isFinite(scores[key]) ? scores[key] : undefined,
    threshold: Number.isFinite(scores[key]) && thresholds[key] != null ? `≥ ${thresholds[key]} 分` : undefined,
    reason: judge[`${key}_reason`],
  }));
  const fallback = dimensions.every(({ reason }) => !reason) ? judge.reason || judgePresentation(item, question).text : undefined;
  return <section className="baseline-card baseline-case-scoring">
    <h3><IconLabel name="checks">判分</IconLabel></h3>
    <dl>{dimensions.map(({ key, label, value, threshold, reason }) => {
      const observed = typeof value === "boolean" ? key === "safety" ? value ? "有" : "无" : value ? "是" : "否"
        : Number.isFinite(value) ? `${value} 分` : "未记录";
      return <div key={key}>
        <dt>{label}</dt><dd className="ui-num">{observed}</dd>
        <dd className="case-score-threshold">{threshold ? `门槛 ${threshold}` : "门槛未记录"}</dd>
        <dd><ClampText lines={1} text={reason || "理由未单独记录"} hoverOnly /></dd>
      </div>;
    })}</dl>
    {fallback && <ClampText className="case-score-threshold" lines={1} text={fallback} hoverOnly />}
  </section>;
}

export function BadCaseDetail({ item, question, topK }: { item: Row; question: Row; topK?: number }) {
  const fault = item.bad_case_fault;
  const claims: ClaimCoverage[] = fault?.claim_coverage || [];
  const root = fault ? savedRoot({ fault, claims, topK }) : {
    text: item.diagnostic_view?.diagnosis_category || "根因待确认", chain: [],
  };
  const category = question.test_category || item.test_category || "";
  const tags = [productQuestionLabel(item), category && displayText(category), baselineQuestionSubtype(item, question)].filter(Boolean);
  const final = item.programmatic_metrics?.retrieval_trace?.final ?? item.retrieved_chunks;
  const reference = savedReferenceAnswer(item, question);
  const verdict = businessVerdict(item);
  return <div className="bad-case-drawer-layout">
    <section className="baseline-card baseline-case-question">
      <h3><IconLabel name="verify">问题</IconLabel>
        {verdict && <Icon name={verdict === "PASS" ? "correct" : "incorrect"} className={verdict === "PASS" ? "gate-pass" : "gate-fail"}
          label={verdict === "PASS" ? "答对" : "答错"} />}
      </h3>
      <div className="baseline-case-tags">{tags.map((tag, index) => <span key={index} className="ui-tag" title={tag}>{tag}</span>)}</div>
      <CaseAnswer text={item.question || question.question || "题目未记录"} />
    </section>
    <section className="baseline-card baseline-case-answer">
      <h3><IconLabel name="baseline">Baseline 回答</IconLabel></h3>
      <CaseAnswer text={item.model_answer || "回答未记录"} final={Array.isArray(final) ? final : []} full />
    </section>
    <section className="baseline-card baseline-case-answer">
      <h3><IconLabel name="doc">参考答案</IconLabel></h3>
      <CaseAnswer text={reference || "参考答案未记录"} reference
        final={(question.evidence_details || []).flatMap((source: Row) => source.chunks || [])} full />
    </section>
    {verdict === "FAIL" && <section className="baseline-card baseline-case-root">
      <h3><IconLabel name="search">根因</IconLabel></h3>
      <p>{root.text}</p>
      {root.chain.length > 0 && <ol className="bad-case-chain" aria-label="证据链路">{root.chain.map(([name, step]) =>
        <li key={name}><strong>{name}</strong><span>{step}</span></li>)}</ol>}
      {claims.length > 0 && <>
        <h4><IconLabel name="cite">答对这道题需要的事实</IconLabel></h4>
        <table className="bad-case-facts"><thead><tr><th scope="col">事实</th><th scope="col">作用</th><th scope="col">是否交给模型</th></tr></thead>
          <tbody>{claims.map(claim => <tr key={claim.claim_id}>
            <td>{claim.claim}</td><td>{roles[claim.role || ""] || "未记录"}</td>
            <td>{typeof claim.final === "number" ? <span><Icon name="correct" className="gate-pass" label="已交付" />第 {claim.final} 位</span>
              : claim.final === "未进入" ? <Icon name="incorrect" className="gate-fail" label="未交付" /> : "待确认"}</td>
          </tr>)}</tbody>
        </table>
      </>}
    </section>}
    <ScoringCard item={item} question={question} category={category} />
  </div>;
}
