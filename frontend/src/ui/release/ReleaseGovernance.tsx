import { useEffect, useState, type ReactNode } from "react";
import { goldenCached, goldenFetch } from "../../goldenCache";
import { DrawerShell } from "../../components/Dialog";
import { localShortTime } from "../../display";
import { Card } from "../Primitives";
import { Icon, IconLabel, type IconName } from "../icons";

type Approval = { decision?: string; actor?: string; created_at?: string; target_id?: string };
type ReleaseReview = {
  checks?: { label: string; ok?: boolean }[];
  gates?: (Approval | null)[];
  rollback_rehearsal?: { version_id: string; rollback_version_id: string; passed: boolean };
};
type GoldenFreeze = {
  id: string;
  status: string;
  source: string;
  created_at?: string;
  snapshot?: { question_ids?: string[] };
};
type Step = {
  title: string;
  icon: IconName;
  owner: string;
  passed?: boolean;
  summary: string;
  auditSummary?: string;
  facts: { label: string; value?: string }[];
};

export function useReleaseReview(candidateId?: string) {
  const [record, setRecord] = useState<{ id: string; review: ReleaseReview }>();
  const path = candidateId && `/api/release-review?candidate_id=${encodeURIComponent(candidateId)}`;
  useEffect(() => {
    if (!candidateId || !path) return;
    let mounted = true;
    void goldenFetch<ReleaseReview>(candidateId, path)
      .then(review => { if (mounted) setRecord({ id: candidateId, review }); }).catch(() => {});
    return () => { mounted = false; };
  }, [candidateId, path]);
  return record?.id === candidateId ? record?.review : path && candidateId ? goldenCached<ReleaseReview>(candidateId, path) : undefined;
}

const goldenId = (version: any) => version?.snapshot?.golden_snapshot || version?.snapshot?.dataset_snapshot_version;
const recordedTime = (date?: string) => date && Number.isFinite(Date.parse(date)) ? localShortTime(date) : undefined;

export function useGoldenFreeze(version: any) {
  const id = goldenId(version);
  const path = "/api/governance/snapshots?light=true";
  const [records, setRecords] = useState<GoldenFreeze[]>();
  useEffect(() => {
    if (!id) return;
    let mounted = true;
    void goldenFetch<GoldenFreeze[]>(id, path)
      .then(rows => { if (mounted && Array.isArray(rows)) setRecords(rows); }).catch(() => {});
    return () => { mounted = false; };
  }, [id]);
  const saved = id && goldenCached<GoldenFreeze[]>(id, path);
  return (records ?? saved)?.find?.((row: GoldenFreeze) => row.id === id && row.status === "approved" && row.source === "human_review");
}

export function hardGateScore(gates: any) {
  const { passed_count: passed, total } = gates ?? {};
  return Number.isInteger(passed) && Number.isInteger(total) && total > 0 && passed >= 0 && passed <= total
    ? { passed, total } : undefined;
}

export function releaseSteps(version: any, rollback: any, name: string, rollbackName?: string, review?: ReleaseReview, freeze?: GoldenFreeze): Step[] {
  const snapshot = version?.snapshot || {};
  const freezeTime = recordedTime(freeze?.created_at);
  const frozenCount = freeze?.snapshot?.question_ids?.length;
  const approval = review?.gates?.[1];
  const recommendation = snapshot.recommendation?.result || snapshot.recommendation;
  const experimentId = snapshot.recommendation?.experiment_id;
  const releaseTime = snapshot.release_time || version?.created_at;
  const reportApproval = approval &&
    (!experimentId || !approval.target_id || approval.target_id === experimentId) &&
    (!approval.created_at || !releaseTime || Date.parse(approval.created_at) <= Date.parse(releaseTime)) ? approval : undefined;
  const recommendationConfirmed = snapshot.candidate_id && recommendation?.recommended_candidate === snapshot.candidate_id &&
    recommendation?.report_confirmation;
  const confirmed = reportApproval?.decision === "approved" ? true : reportApproval?.decision === "rejected" ? false
    : recommendationConfirmed ? true : undefined;
  const publishing = snapshot.human_release;
  const publication = publishing && (!publishing.target_id || publishing.target_id === snapshot.candidate_id) ? publishing : undefined;
  const approved = publication?.decision === "approved" ? true : publication?.decision === "rejected" ? false : undefined;
  const gates = snapshot.hard_gate_results || snapshot.evaluation_result?.gates;
  const gateScore = hardGateScore(gates);
  const gateText = gateScore ? `${gateScore.passed}/${gateScore.total}` : undefined;
  const hardPassed = gates?.passed ?? (gateScore ? gateScore.passed === gateScore.total : undefined);
  const regression = snapshot.regression || snapshot.evaluation_result?.regression;
  const newErrors = regression?.new_regressions ?? snapshot.evaluation_result?.new_regression_question_ids?.length;
  const regressionText = regression?.status === "PASS" ? "通过" : regression?.status === "FAIL" ? "未通过" : undefined;
  const rehearsal = review?.rollback_rehearsal;
  const rehearsed = rollback && rehearsal?.version_id === version?.id && rehearsal?.rollback_version_id === rollback.id
    ? rehearsal?.passed : undefined;
  const eligible = hardPassed === false || regression?.status === "FAIL" || newErrors > 0 || rehearsed === false ? false
    : hardPassed === true && regression?.status === "PASS" && newErrors === 0 && rehearsed === true ? true : undefined;
  const hasNewErrorCount = Number.isInteger(newErrors) && newErrors >= 0;
  const regressionDetail = [regressionText, hasNewErrorCount ? `新增错题 ${newErrors}` : undefined].filter(Boolean).join(" · ");
  const rehearsalDetail = rehearsed === true ? `在独立环境里成功恢复 ${rollbackName || "回滚点"}`
    : rehearsed === false ? "回滚演练未通过" : "未记录此版本的回滚演练";
  const eligibilityText = [
    gateText && (hasNewErrorCount ? gateText : `Hard Gate ${gateText}`),
    hasNewErrorCount ? `新增错题 ${newErrors}` : regressionText && `Regression Check ${regressionText}`,
    rehearsed === true && "演练通过",
  ].filter(Boolean).join(" · ");
  const running = version?.status === "active";
  return [
    {
      title: "Gate 1 · 题卷冻结", icon: "golden", owner: "人工", passed: freeze ? true : undefined,
      summary: frozenCount ? `${frozenCount} 题已冻结` : freeze ? "已记录冻结" : "未记录题卷冻结",
      facts: [
        { label: "冻结题卷", value: frozenCount ? `${frozenCount} 题，作为各轮共同的评测依据` : freeze ? "已保存" : "未找到此版本关联的 Golden 冻结记录" },
        { label: "审核来源", value: freeze ? "Golden 人工审核" : undefined },
        { label: "冻结时间", value: freezeTime },
      ],
    },
    {
      title: "Gate 2 · 推荐确认", icon: "recommend", owner: "人工", passed: confirmed,
      summary: confirmed ? `已复核 ${name} 的实验结论` : confirmed === false ? "实验结论未获确认" : "未记录实验结论复核",
      facts: [
        { label: "推荐方案", value: snapshot.candidate_id ? name : undefined },
        { label: "复核结论", value: confirmed ? "实验结论经人工确认" : confirmed === false ? "未获确认" : "未记录复核" },
        { label: "记录执行者", value: reportApproval?.actor },
        { label: "确认时间", value: recordedTime(reportApproval?.created_at) },
      ],
    },
    {
      title: "发布资格", icon: "gate", owner: "系统", passed: eligible,
      summary: eligibilityText || "未记录发布资格",
      auditSummary: [gateText && `Hard Gate ${gateText}`, regressionDetail && `Regression Check ${regressionDetail}`, rehearsalDetail].filter(Boolean).join(" · "),
      facts: [
        { label: "Hard Gate", value: gateText },
        { label: "Regression Check", value: regressionDetail },
        { label: "回滚演练", value: rehearsalDetail },
      ],
    },
    {
      title: "Gate 3 · 发布批准", icon: "approval", owner: "人工", passed: approved,
      summary: approved ? "批准上线并保存快照" : approved === false ? "发布未获批准" : "未记录发布批准",
      auditSummary: approved && recordedTime(releaseTime) ? `批准上线并保存快照 · ${recordedTime(releaseTime)} 上线` : undefined,
      facts: [
        { label: "审批结论", value: approved ? "批准上线并保存快照" : approved === false ? "未获批准" : "未记录人工发布批准" },
        { label: "授权方", value: publication?.authorizer || publication?.actor },
        { label: "确认方", value: publication?.confirmed_by },
        { label: "批准时间", value: recordedTime(publication?.created_at) },
      ],
    },
    {
      title: running ? rollback ? "线上运行 · 可回滚" : "线上运行" : "线上运行 · 无记录",
      icon: "status", owner: "系统", passed: running ? true : undefined,
      summary: running ? rollbackName ? `可整体恢复 ${rollbackName} 配置` : "未记录回滚点" : "未记录线上配置",
      facts: [
        { label: "当前线上", value: running ? name : undefined },
        { label: "关联回滚点", value: rollbackName },
        { label: "回滚范围", value: rollback ? "恢复整套配置并校验知识库兼容性" : undefined },
      ],
    },
  ];
}

export function ReleaseMark({ passed }: { passed?: boolean }) {
  return <Icon name={passed === true ? "correct" : passed === false ? "incorrect" : "unchanged"}
    className={passed === true ? "release-check-pass" : passed === false ? "release-check-fail" : ""}
    label={passed === true ? "已通过" : passed === false ? "未通过" : "证据未齐"} />;
}

export function ReleaseGovernance({ steps, action }: { steps: Step[]; action?: ReactNode }) {
  const [selected, setSelected] = useState<number | null>(null);
  const detail = selected == null ? undefined : steps[selected];
  return <>
    <Card className="release-governance" aria-labelledby="release-governance-title">
      <header><h2 id="release-governance-title"><IconLabel name="gate">发布治理链</IconLabel></h2>{action}</header>
      <ol className="release-check-grid">
        {steps.map(({ title, icon, owner, passed, summary }, index) => <li key={title}>
          <button type="button" className="release-step" aria-haspopup="dialog" onClick={() => setSelected(index)}>
            <span className="release-step-icon" data-owner={owner}><Icon name={icon} /></span>
            <span className="release-step-mark"><ReleaseMark passed={passed} /></span>
            <strong>{title}</strong>
            <small title={summary}>{summary}</small>
          </button>
        </li>)}
      </ol>
    </Card>
    {detail && <DrawerShell className="release-gate-drawer" title={detail.title} titleIcon={detail.icon} headerTags={[detail.owner]}
      open onOpenChange={open => !open && setSelected(null)}>
      <div className="drawer-body">
        <Card>
          <h3><IconLabel name="checks">核对依据</IconLabel><ReleaseMark passed={detail.passed} /></h3>
          <dl className="release-gate-facts">{detail.facts.filter(fact => fact.value).map(({ label, value }) =>
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </Card>
      </div>
    </DrawerShell>}
  </>;
}
