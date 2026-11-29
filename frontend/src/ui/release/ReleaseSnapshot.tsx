import { IconLabel } from "../icons";
import { CheckCircle2, Circle, ChevronRight } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { getJson } from "../../api";
import { DrawerShell } from "../../components/Dialog";
import { schemeName } from "../../components/EvolutionStory";
import { localShortTime } from "../../display";
import { parameterLabel, parameterValue, parameterGroups } from "../settings/parameters";
import { Card, Section } from "../Primitives";

const keys = [...Object.values(parameterGroups).flat(), "temperature", "metadata_filter", "alias_mapping"];

type ReleaseReview = {
  candidate_id?: string;
  checks?: { label: string; ok?: boolean }[];
  gates?: ({ decision?: string; created_at?: string } | null)[];
  rollback_rehearsal?: { version_id: string; rollback_version_id: string; passed: boolean };
};

export function useReleaseReview(candidateId?: string) {
  const [record, setRecord] = useState<{ id: string; review: ReleaseReview }>();
  useEffect(() => {
    if (!candidateId) return;
    let mounted = true;
    void getJson<ReleaseReview>(`/api/release-review?candidate_id=${encodeURIComponent(candidateId)}`)
      .then(review => { if (mounted) setRecord({ id: candidateId, review }); }).catch(() => {});
    return () => { mounted = false; };
  }, [candidateId]);
  return record?.id === candidateId ? record?.review : undefined;
}

export function sourceName(version: any, candidates: any[]) {
  if (version?.provenance === "bootstrap") return "Baseline";
  const id = version?.snapshot?.candidate_id;
  return id ? schemeName(candidates.find(candidate => candidate.id === id), id, false) : "方案未记录";
}

export function releaseDate(version: any): string {
  return localShortTime(version?.snapshot?.release_time || version?.created_at);
}

export function versionName(version: any): string {
  const id = version?.id;
  if (version?.provenance === "published" && /^production-\d{14}$/.test(id)) return id;
  if (version?.provenance === "bootstrap" && /^rollback-point-[a-z0-9-]+$/.test(id)) return id;
  if (version?.status === "active") return "当前线上配置";
  return version?.provenance === "bootstrap" ? "Baseline 初始配置" : "历史版本";
}

export function correctCount(result: any) {
  return result?.evaluation_complete !== false && Number.isInteger(result?.total) && Number.isInteger(result?.bad_case_count) &&
    result.total > 0 && result.bad_case_count >= 0 && result.bad_case_count <= result.total
    ? result.total - result.bad_case_count : null;
}

export function versionResult(version: any, evaluation: any) {
  const snapshot = version?.snapshot;
  if (snapshot?.evaluation_result) return snapshot.evaluation_result;
  if (version?.provenance === "bootstrap" && snapshot?.baseline_run_id &&
    snapshot.baseline_run_id === evaluation?.id && (evaluation.status == null || evaluation.status === "completed") &&
    evaluation.result?.evaluation_complete !== false) return evaluation.result;
  return undefined;
}

export function score(result: any) {
  const correct = correctCount(result);
  return correct == null ? "—" : `${correct}/${result.total}`;
}

export function parameterRows(config: any, baseline: any) {
  return keys.filter(key => Object.hasOwn(config || {}, key)).map(key => {
    const value = parameterValue(key, config[key]);
    const before = parameterValue(key, baseline?.[key]);
    return { key, label: parameterLabel(key), value, before, comparable: before !== "—" && value !== "—",
      changed: before !== "—" && value !== "—" && before !== value };
  });
}

function approvalEvidence(version: any, rollback: any, review?: ReleaseReview) {
  const snapshot = version?.snapshot || {};
  const saved = snapshot.recommendation?.result || snapshot.recommendation;
  const approval = review?.gates?.[1];
  const recordedBeforeRelease = !approval?.created_at || !version?.created_at ||
    Date.parse(approval.created_at) <= Date.parse(snapshot.release_time || version.created_at);
  const confirmed = !!snapshot.candidate_id && (
    !!saved?.report_confirmation && saved.recommended_candidate === snapshot.candidate_id ||
    approval?.decision === "approved" && recordedBeforeRelease
  );
  const gates = snapshot.hard_gate_results || snapshot.evaluation_result?.gates;
  const regression = snapshot.regression || snapshot.evaluation_result?.regression;
  const newErrors = regression?.new_regressions ?? snapshot.evaluation_result?.new_regression_question_ids?.length;
  const rehearsal = review?.rollback_rehearsal;
  return {
    confirmed, gateScore: Number.isInteger(gates?.passed_count) && Number.isInteger(gates?.total) ? `${gates.passed_count}/${gates.total}` : "—",
    eligible: (gates?.passed === true || gates?.total > 0 && gates.passed_count === gates.total) && regression?.status === "PASS",
    regression: regression?.status === "PASS" ? "通过" : regression?.status === "FAIL" ? "未通过" : "未记录",
    newErrors: Number.isInteger(newErrors) ? newErrors : null,
    approved: snapshot.human_release?.decision === "approved",
    rehearsed: !!rollback && rehearsal?.version_id === version?.id && rehearsal?.rollback_version_id === rollback.id && rehearsal?.passed === true,
  };
}

function CheckMark({ passed }: { passed: boolean }) {
  return passed ? <CheckCircle2 className="release-check-pass" size={16} aria-label="已通过" />
    : <Circle className="muted" size={16} aria-hidden="true" />;
}

export function ReleaseChecks({ version, rollback, name, review, action }: {
  version: any; rollback: any; name: string; review?: ReleaseReview; action?: ReactNode;
}) {
  const evidence = approvalEvidence(version, rollback, review);
  const rows = [
    { title: "推荐确认", owner: "人工", passed: evidence.confirmed,
      lines: [version?.snapshot?.candidate_id ? `Agent 推荐 ${name}` : "暂无已上线的推荐方案", evidence.confirmed ? "实验结论已复核" : "未记录实验结论复核"] },
    { title: "发布资格", owner: "系统", passed: evidence.eligible,
      lines: [`Hard Gate ${evidence.gateScore}`, `Regression Check ${evidence.regression}${evidence.newErrors == null ? "" : `，新增错题 ${evidence.newErrors}`}`] },
    { title: "发布批准", owner: "人工", passed: evidence.approved,
      lines: [evidence.rehearsed ? "回滚演练通过" : "未记录回滚演练", evidence.approved ? "批准上线并保存快照" : "未记录发布批准"] },
  ];
  return <Section title="上线前的三道检查" action={action}>
    <ol className="release-check-grid">
      {rows.map(({title, owner, passed, lines}) => <li key={title}>
        <div className="release-check-heading"><CheckMark passed={passed} /><strong>{title}</strong><span className="muted">{owner}</span></div>
        {lines.map(line => <p key={line}>{line}</p>)}
        <ChevronRight className="release-check-arrow" size={16} aria-hidden="true" />
      </li>)}
    </ol>
  </Section>;
}

export function ReleaseSnapshot({ version, rollback, baseline, name, rollbackName, result, onClose }: {
  version: any; rollback: any; baseline: any; name: string; rollbackName?: string; result: any; onClose: () => void;
}) {
  const snapshot = version.snapshot || {};
  const review = useReleaseReview(snapshot.candidate_id);
  const evidence = approvalEvidence(version, rollback, review);
  const rows = parameterRows(version.config, baseline);
  const correct = correctCount(result);
  const archived = version.status !== "active";
  const from = version.provenance === "bootstrap" ? "Baseline 初始配置" : snapshot.candidate_id ? `Agent 推荐的 ${name}` : "方案来源未记录";
  const basis = correct == null ? "未记录完整评测结果" :
    `${snapshot.golden_snapshot || snapshot.dataset_snapshot_version ? "冻结考卷 " : ""}${result.total} 题答对 ${correct} 题`;
  const audits = [
    { passed: evidence.confirmed, text: evidence.confirmed ? "实验结论经人工确认" : "未记录实验结论复核", owner: "人工" },
    { passed: evidence.eligible, text: `Hard Gate ${evidence.gateScore}，Regression Check ${evidence.regression}${evidence.newErrors == null ? "" : `，新增错题 ${evidence.newErrors}`}`, owner: "系统" },
    { passed: evidence.rehearsed, text: evidence.rehearsed ? `回滚演练在独立环境里成功恢复 ${rollbackName}` : "未记录此版本的回滚演练", owner: "系统" },
    { passed: evidence.approved, text: evidence.approved ? `人工批准发布 · ${releaseDate(version)} 上线` : "未记录人工发布批准", owner: "人工" },
  ];
  return <DrawerShell className="release-snapshot-drawer" open onOpenChange={open => !open && onClose()}
    title={versionName(version)} headerTags={[name, ...(correct == null ? [] : [score(result)]),
      archived ? "历史版本" : "运行中", ...(rollbackName ? [`回滚点 ${rollbackName}`] : [])]}>
    <div className="drawer-body">
      <Card><dl className="release-snapshot-summary">
        <div><dt><IconLabel name="candidate">来自</IconLabel></dt><dd>{from}</dd></div>
        <div><dt><IconLabel name="checks">上线依据</IconLabel></dt><dd>{basis}</dd></div>
        <div><dt><IconLabel name="loop">出问题时</IconLabel></dt><dd>{rollbackName ? `可在版本记录中回滚至 ${rollbackName}` : archived ? "可在版本记录中选择此版本" : "未找到可用回滚点"}</dd></div>
      </dl></Card>
      <Card>
        <header className="release-snapshot-heading"><h3><IconLabel name="pipeline">完整配置</IconLabel></h3>{rows.some(row => row.changed) && <span className="muted">蓝色为相对 Baseline 改动的参数</span>}</header>
        {rows.length ? <dl className="release-snapshot-config">{rows.map(({key, label, value, changed}) =>
          <div key={key}><dt>{label}</dt><dd className={changed ? "parameter-changed" : undefined}>{value}</dd></div>)}</dl>
          : <p className="muted">未记录版本配置。</p>}
      </Card>
      <Card>
        <h3><IconLabel name="approval">审批与回滚依据</IconLabel></h3>
        {version.provenance === "bootstrap" ? <p>这是保存的 Baseline 配置。选择回滚时，系统会核对配置与知识库是否兼容。</p> :
          <ul className="release-audit">{audits.map(({passed, text, owner}) => <li key={owner + text}>
            <CheckMark passed={passed} /><span>{text}</span><small className="muted">{owner}</small>
          </li>)}</ul>}
      </Card>
    </div>
  </DrawerShell>;
}
