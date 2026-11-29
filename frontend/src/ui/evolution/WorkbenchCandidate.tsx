import { IconLabel } from "../icons";
import { useEffect, useState } from "react";
import { errorMessage } from "../../api";
import { detailJson } from "../../preload";
import { presentationText } from "../../display";
import { DrawerShell } from "../../components/Dialog";
import { diffParams } from "../../presentation/format";
import { parameterNames } from "../../presentation/terms";
import { Card, Tag } from "../Primitives";
import { paramValue, shortId } from "./model";
import { GateBar, gateGroups } from "./WorkbenchGates";
import { changeTags, dComposition, deltaComplete, idsText, previousRun, scoreText, shortName, type BadCaseDiagnosis, type Run, type WorkbenchData } from "./workbenchData";

type CaseRow = { question_id: string; question?: string; passed?: boolean };
type SavedRun = { id: string; status: string; dataset_version_id?: string; judge?: { evaluation_identity?: string }; cases?: CaseRow[] };
type CaseChange = CaseRow & { before?: boolean };
type AnswerPair = { question?: string; before: unknown; after: unknown; baseline: SavedRun; current: SavedRun; candidateName: string };
const changes = ["保持答对", "修好", "新增错题", "仍未修好", "未判定"];
const changeIndex = (row: CaseChange) => row.passed === true ? row.before === true ? 0 : row.before === false ? 1 : 4
  : row.passed === false ? row.before === true ? 2 : row.before === false ? 3 : 4 : 4;
const casePath = (runId: string, question?: string) => `/api/evaluations/${encodeURIComponent(runId)}/${question ? `cases/${encodeURIComponent(question)}` : "comparison-cases"}`;
const verdict = (passed: boolean | undefined) => passed === true ? "答对" : passed === false ? "答错" : "未判定";

const hypotheses: Record<string, string> = {
  top_k: "调整交给模型的证据数量，验证能否纳入答题需要的片段",
  candidate_k: "调整检索候选池大小，验证重排能否选到所需证据",
  query_rewrite: "规范原问题的表述，验证能否找回别名或口语对应的证据",
  multi_query: "用多种问法检索，验证是否能扩大相关证据的覆盖",
  rerank: "调整候选片段的重排方式，验证所需证据能否进入最终上下文",
  hybrid_alpha: "调整关键词匹配与语义检索的权重，验证是否更容易找到所需证据",
  prompt_strategy: "调整回答提示，验证能否改善回答约束",
};
const unknown = "暂无保存记录";

function reasons(data: WorkbenchData, run: Run, tags: string[], parent: Run | undefined, cases: BadCaseDiagnosis[]) {
  if (run.letter !== "D") {
    const hypothesis = Object.keys(run.changes ?? {}).flatMap(key => hypotheses[key] ?? []);
    const findings = [{ code: "recall", label: "没检索到必要证据" }, { code: "ranking", label: "找到但未把必要证据交给模型" }].flatMap(({ code, label }) => {
      const ids = cases.filter(row => row.run_id === parent?.runId && run.targets?.includes(row.question_id)
        && row.result?.bad_case_fault?.diagnosis_version === "126b" && row.result.bad_case_fault.code === code).map(row => row.question_id);
      return ids.length ? [`${idsText(ids)} ${label}`] : [];
    });
    const wrong = parent?.passed && run.targets?.filter(id => !parent.passed!.includes(id));
    return [
      ["发现", findings.length ? `${findings.join("。")}。` : wrong?.length && parent ? `${shortName(parent)} 仍答错 ${idsText(wrong)}，本次针对这些题试改。`
        : run.targets?.length ? `本次针对 ${idsText(run.targets)} 的已保存问题记录。` : undefined],
      ["假设", hypothesis.length ? `${hypothesis.join("。")}。` : undefined],
      ["改动", tags.length ? tags.join("、") : undefined],
      ["预期", run.predicted?.length ? `评测前预计修好 ${idsText(run.predicted)}。` : undefined],
    ];
  }
  const { trigger, dParent } = data;
  const qualified = trigger?.qualified_ids?.flatMap(id => data.byId.get(id) ?? []) ?? [];
  const composition = dComposition(data);
  const previous = dParent && (dParent === data.baseline ? run.comparison : run.fromWinner);
  const gain = deltaComplete(previous) && previous.fixed.length ? `相对底座实测修好 ${idsText(previous.fixed)}。` : "";
  const sameScoreSlower = dParent?.p50 != null && qualified.some(item => item !== dParent && item.score === dParent.score && item.p50 != null && item.p50 > dParent.p50!);
  return [
    ["触发", trigger?.reason === "two_qualified" && qualified.length ? `${qualified.map(shortName).join("、")} 已合格，触发组合评测。`
      : trigger?.reason === "converged" ? "当前最优满足保存的收敛条件，触发组合评测。" : undefined],
    ["底座", dParent && `沿用 ${shortName(dParent)}${scoreText(dParent) ? `（答对 ${scoreText(dParent)}）` : ""}的配置。${sameScoreSlower ? "它比另一同分合格方案的 P50 更短。" : ""}`],
    ["并入", composition?.merged.length ? `并入 ${composition.merged.join("、")}。${composition.sourceBreaks.length ? `来源方案新增错题 ${idsText(composition.sourceBreaks)}。` : ""}` : undefined],
    ["调节", composition?.tuning && `${composition.tuning}。${composition.recovered.length ? `${idsText(composition.recovered)} 在来源方案中答错，在 D 中答对。` : ""}${gain}`],
  ];
}

export function WorkbenchCandidate({ data, run, cases, released, onClose, onCompare }: {
  data: WorkbenchData; run: Run; released: boolean; onClose: () => void;
  cases: BadCaseDiagnosis[]; onCompare: (row: AnswerPair) => void;
}) {
  const { baseline, dSources, tuningKey } = data;
  const previous = previousRun(data, run);
  const parent = data.byId.get(run.parentId ?? "") ?? previous;
  const params = diffParams(baseline.config, run.config).filter(row => Object.hasOwn(parameterNames, row.key));
  const tags = changeTags(Object.fromEntries(params.map(row => [row.key, row.after])), baseline.config);
  const badge = run.complete && run.qualified != null ? run.qualified ? "合格" : "不合格" : "资格未判定";
  const previousDelta = previous === baseline ? run.comparison : run.fromWinner;
  const relative = run.complete && previous?.complete && run.total != null && run.total === previous.total
    && run.score != null && previous.score != null && deltaComplete(previousDelta) ? run.score - previous.score : null;
  const previousScore = relative == null ? "—" : relative > 0 ? `多答对 ${relative} 题` : relative < 0 ? `少答对 ${-relative} 题` : "答对数持平";
  const score = run.complete ? scoreText(run) : undefined;
  const gateTotal = run.complete && run.gates ? `${run.gates.passed_count}/${run.gates.total}` : undefined;
  const groups = gateGroups.map(group => ({
    label: group.label,
    items: group.metrics.flatMap(metric => run.gates?.gates?.find(gate => gate.metric === metric) ?? []),
  }));
  const paramSource = (key: string) => {
    if (run.letter === "D") {
      if (key === tuningKey) return "新增调节";
      const merged = dSources.find(source => source.key === key);
      if (merged) return `并入 ${shortName(merged.run)}`;
    }
    if (run.changes && Object.hasOwn(run.changes, key)) return shortName(run);
    if (parent && parent !== baseline && parent.config && Object.is(parent.config[key], run.config?.[key])) return `底座 ${shortName(parent)}`;
    return unknown;
  };
  return <DrawerShell open onOpenChange={open => !open && onClose()} title={run.letter === "D" ? run.name : shortName(run)}
    titleIcon="candidate" configurationTags={tags.map(tag => tag.replace(/^Prompt Strategy /, "Prompt "))}
    headerBadge={<span className={`wb-candidate-badge${run.complete && run.qualified ? " is-qualified" : ""}`}>{badge}{released && " · 已发布"}</span>}
    className="workbench-drawer wb-candidate-drawer">
    <div className="wb-candidate-body">
      <Card variant="focus" aria-label="方案结论"><dl className="wb-candidate-facts">
        <div><dt><IconLabel name="correct">答对</IconLabel></dt><dd>{score && baseline.complete && baseline.score != null && baseline.total === run.total && <small>{baseline.score} → </small>}{score ?? "—"}</dd></div>
        <div><dt><IconLabel name="compare">相对 {previous ? shortName(previous) : "上一版"}</IconLabel></dt><dd>{previousScore}</dd></div>
        <div><dt><IconLabel name="bad">新增错题</IconLabel></dt><dd>{run.complete && deltaComplete(run.comparison) ? run.comparison.broken.length : "—"}</dd></div>
        <div><dt><IconLabel name="gate">Hard Gate</IconLabel></dt><dd>{gateTotal ?? "—"}</dd></div>
      </dl></Card>
      <Card><h3><IconLabel name="thinking">Agent 为什么这样做</IconLabel></h3><div className="wb-candidate-reasons">{reasons(data, run, changeTags(run.changes, parent?.config), parent, cases).map(([label, text]) =>
        <div key={label}><b>{label}</b><p>{text ?? unknown}</p></div>)}</div></Card>
      <Card><h3><IconLabel name="pipeline">参数改动</IconLabel></h3>{params.length > 0 ? <div className="wb-table-scroll"><table className="wb-candidate-params"><thead><tr>
        <th scope="col">参数</th><th scope="col">Baseline</th><th scope="col">本方案</th><th scope="col">来自</th>
      </tr></thead><tbody>{params.map(({key, before, after}) => <tr key={key}><th scope="row">{parameterNames[key]}</th>
        <td>{paramValue(key, before)}</td><td><b>{paramValue(key, after)}</b></td><td>{paramSource(key)}</td></tr>)}</tbody></table></div>
        : <p className="wb-empty">暂无保存的参数差异</p>}</Card>
      <CandidateQuestions baseline={baseline} run={run} onCompare={onCompare} />
      <Card><header><h3><IconLabel name="gate">Hard Gate{gateTotal && ` ${gateTotal}`}</IconLabel></h3><small className="wb-threshold-note">竖线为上线门槛</small></header>
        {run.complete && groups.some(group => group.items.length) ? <div className="wb-candidate-gates">{groups.map(group =>
          <section key={group.label}><b>{group.label}</b>{group.items.length ? group.items.map(gate => <GateBar key={gate.metric} gate={gate} />)
            : <p className="wb-empty">暂无保存的指标</p>}</section>)}</div> : <p className="wb-empty">暂无完整的 Hard Gate 结果</p>}
      </Card>
    </div>
  </DrawerShell>;
}

function CandidateQuestions({ baseline, run, onCompare }: { baseline: Run; run: Run; onCompare: (row: AnswerPair) => void }) {
  const baselineId = baseline.runId;
  const runId = run.runId;
  const available = baseline.complete && run.complete && Boolean(baselineId && runId);
  const [saved, setSaved] = useState<{ before: SavedRun; after: SavedRun; rows: CaseChange[] }>();
  const [message, setMessage] = useState("");
  const [selection, setSelection] = useState<string>();
  const [compare, setCompare] = useState<{ loading?: boolean; error?: string }>({});
  useEffect(() => {
    if (!available || !baselineId || !runId) return;
    let active = true;
    void Promise.all([detailJson<SavedRun>(casePath(baselineId)), detailJson<SavedRun>(casePath(runId))]).then(([before, after]) => {
      if (before.id !== baselineId || after.id !== runId || before.status !== "completed" || after.status !== "completed"
        || !before.dataset_version_id || before.dataset_version_id !== after.dataset_version_id
        || !before.judge?.evaluation_identity || before.judge.evaluation_identity !== after.judge?.evaluation_identity) {
        throw new Error("保存的评测身份或题卷不一致，暂无逐题对照。");
      }
      const earlier = new Map(before.cases?.map(row => [row.question_id, row]));
      const rows = (after.cases ?? []).map(row => {
        const prior = earlier.get(row.question_id);
        return { ...row, before: prior?.passed, question: row.question || prior?.question };
      }).sort((a, b) => shortId(a.question_id).localeCompare(shortId(b.question_id), "en", { numeric: true }));
      if (active) setSaved({ before, after, rows });
    }).catch(reason => { if (active) setMessage(errorMessage(reason)); });
    return () => { active = false; };
  }, [available, baselineId, runId]);

  const rows = saved?.rows ?? [];
  const selected = rows.find(row => row.question_id === selection) ?? rows.find(row => changeIndex(row) === 1) ?? rows[0];
  useEffect(() => {
    if (!compare.loading || !selected || !saved || !baselineId || !runId) return;
    let active = true;
    const id = selected.question_id;
    void Promise.all([baselineId, runId].map(key => detailJson<{ status: string; case: CaseRow }>(casePath(key, id)))).then(([before, after]) => {
      if ([before, after].some(row => row.status !== "completed" || row.case?.question_id !== id)) throw new Error("暂无这道题的完整对照记录。");
      if (!active) return;
      setCompare({});
      onCompare({ question: selected.question, before: before.case, after: after.case, baseline: saved.before, current: saved.after, candidateName: shortName(run) });
    }).catch(reason => { if (active) setCompare({ error: errorMessage(reason) }); });
    return () => { active = false; };
  }, [compare.loading, selected, saved, baselineId, runId, onCompare, run.name, run.letter, run.round]);

  const complete = saved?.before.cases?.length === baseline.total && rows.length === run.total && rows.every(row => changeIndex(row) !== 4);
  return <Card><header><h3><IconLabel name="compare">题目变化</IconLabel></h3>{rows.length > 0 && <small>相对 Baseline，点击题号查看</small>}</header>
    {rows.length ? <>
      {complete && <div className="wb-question-groups">{[1, 3, 2].map(tone => {
        const ids = rows.filter(row => changeIndex(row) === tone).map(row => shortId(row.question_id));
        return <section key={tone}><div><IconLabel name={tone === 1 ? "fixed" : "bad"}>{changes[tone]}</IconLabel><strong>{ids.length}</strong></div>
          {ids.length ? <div className="wb-question-tags" aria-label={`${changes[tone]}题号`}>
            {ids.map((id, index) => <Tag key={`${id}-${index}`} text={id} />)}</div> : <small>无</small>}</section>;
      })}</div>}
      <div className="wb-question-grid">{rows.map(row => {
        const tone = changeIndex(row);
        const id = shortId(row.question_id);
        return <button key={row.question_id} type="button" className="ui-question-dot" data-tone={tone}
          data-verdict={row.passed === true ? "PASS" : row.passed === false ? "FAIL" : undefined}
          aria-pressed={row === selected} aria-label={`${id} ${changes[tone]}`}
          title={presentationText(row.question ?? id)} onClick={() => { setCompare({}); setSelection(row.question_id); }}>
          {tone !== 0 && id}</button>;
      })}</div>
      {selected && <div className="wb-question-selected">
        <b>{shortId(selected.question_id)}</b><span title={presentationText(selected.question ?? "")}>{presentationText(selected.question ?? "题干未采集")}</span>
        <small>{verdict(selected.before)} → {verdict(selected.passed)}</small>
        <button type="button" className="text-button" disabled={compare.loading || changeIndex(selected) === 4} onClick={() => setCompare({ loading: true })}>看回答对比</button>
      </div>}
      {compare.error && <p className="wb-empty" role="alert">{compare.error}</p>}
    </> : <p className="wb-empty" role={message ? "alert" : available && !saved ? "status" : undefined}>
      {message || (available && !saved ? "正在读取保存的题目" : "暂无完整的逐题对照")}</p>}
  </Card>;
}
