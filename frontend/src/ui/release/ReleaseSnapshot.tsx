import { IconLabel } from "../icons";
import { DrawerShell } from "../../components/Dialog";
import { schemeName } from "../../components/EvolutionStory";
import { localShortTime } from "../../display";
import { parameterLabel, parameterValue, parameterGroups } from "../settings/parameters";
import { Card } from "../Primitives";
import { ReleaseMark, releaseSteps, useGoldenFreeze, useReleaseReview } from "./ReleaseGovernance";

const keys = [...Object.values(parameterGroups).flat(), "temperature", "metadata_filter", "alias_mapping"];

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

export function ReleaseSnapshot({ version, rollback, baseline, name, rollbackName, result, onClose }: {
  version: any; rollback: any; baseline: any; name: string; rollbackName?: string; result: any; onClose: () => void;
}) {
  const snapshot = version.snapshot || {};
  const review = useReleaseReview(snapshot.candidate_id);
  const freeze = useGoldenFreeze(version);
  const auditSteps = releaseSteps(version, rollback, name, rollbackName, review, freeze).slice(0, 4);
  const rows = parameterRows(version.config, baseline);
  const correct = correctCount(result);
  const archived = version.status !== "active";
  const from = version.provenance === "bootstrap" ? "Baseline 初始配置" : snapshot.candidate_id ? `Agent 推荐的 ${name}` : "方案来源未记录";
  const basis = correct == null ? "未记录完整评测结果" :
    `${snapshot.golden_snapshot || snapshot.dataset_snapshot_version ? "冻结考卷 " : ""}${result.total} 题答对 ${correct} 题`;
  return <DrawerShell className="release-snapshot-drawer" open onOpenChange={open => !open && onClose()}
    title={versionName(version)} titleIcon="release" headerTags={[name, ...(correct == null ? [] : [score(result)]),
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
          <ul className="release-audit">{auditSteps.map(({ passed, title, icon, summary, auditSummary }) => <li key={title}>
            <IconLabel name={icon}>{title}</IconLabel><ReleaseMark passed={passed} />
            <small>{auditSummary || summary}</small>
          </li>)}</ul>}
      </Card>
    </div>
  </DrawerShell>;
}
