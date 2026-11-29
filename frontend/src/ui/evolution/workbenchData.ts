import { pipelineValue } from "../../display";
import { parameterNames } from "../../presentation/terms";
import { roundAdoptions } from "../overview/OverviewStory";
import type { LedgerEntry } from "./repairAttribution";
import { shortId, type EvolutionModel } from "./model";

export type GateResult = { metric: string; passed?: boolean; actual?: number; threshold?: number; operator?: string };
export type BadCaseDiagnosis = {
  run_id: string;
  question_id: string;
  result?: { question?: string; bad_case_fault?: {
    diagnosis_version?: string; code?: string;
    claim_coverage?: { role?: string; candidates?: number | string; reranked?: number | string; final?: number | string }[];
  } };
};
type Delta = { fixed?: string[]; broken?: string[] };
export type Run = {
  id: string;
  round: number;
  letter: string;
  name: string;
  score: number | null;
  total: number | null;
  p50: number | null;
  qualified: boolean | null;
  complete: boolean;
  passed?: string[];
  comparison?: Delta;
  fromParent?: Delta;
  fromWinner?: Delta;
  remainingIds?: string[];
  gates?: { passed_count: number; total: number; gates?: GateResult[] };
  config?: Record<string, unknown>;
  runId?: string;
  parentId?: string;
  changes?: Record<string, unknown>;
  targets?: string[];
  predicted?: string[];
  hypothesis?: string;
  status: string;
};
export type DTrigger = { reason?: string; qualified_ids?: string[] };
export type RouteStage = number | "D";
type RoundAnalysis = { boundaries?: Record<string, { reason?: string }>; actions?: { action: string; reason?: string }[] };
type RoundPlan = {
  actions?: RoundAnalysis["actions"];
  signals?: { id: string; evidence?: {
    questions?: Record<string, unknown>;
    candidates?: Record<string, { safety?: string[]; safety_failed?: string[] }> | unknown[];
  } }[];
};
export type WorkbenchRound = {
  round: number;
  candidates: Run[];
  parent?: Run;
  winner?: Run;
  reviewed: boolean;
  next?: string;
  remaining?: string[];
  trigger?: DTrigger;
  analysis?: RoundAnalysis;
  plan?: RoundPlan;
};

export const scoreText = (run: Run) => run.score == null || run.total == null ? undefined : `${run.score}/${run.total}`;
export const shortName = (run: Run) => run.letter && run.letter !== "D" ? `R${run.round}-${run.letter}` : run.name;
export const idsText = (ids: string[]) => ids.map(shortId).join("、");
export const deltaComplete = (delta?: Delta): delta is Required<Delta> => Array.isArray(delta?.fixed) && Array.isArray(delta?.broken);

export function changeTags(changes?: Record<string, unknown>, before?: Record<string, unknown>) {
  return Object.entries(changes ?? {}).flatMap(([key, value]) => {
    const label = parameterNames[key];
    if (!label || !["string", "number", "boolean"].includes(typeof value)) return [];
    const next = pipelineValue(value, key);
    const previous = pipelineValue(before?.[key], key);
    return next ? [`${label} ${previous && previous !== next && typeof value !== "boolean" ? `${previous}→` : ""}${next}`] : [];
  });
}

export function workbenchData(experiment: any, evaluation: any, model: EvolutionModel) {
  const strategy = experiment?.result?.strategy126c;
  const ledger: (LedgerEntry & { gates?: Run["gates"] })[] = Array.isArray(strategy?.ledger) ? strategy.ledger : [];
  const entries = new Map(ledger.map(row => [row.id, row]));
  const adoptions = new Map(roundAdoptions(ledger.filter(row => Array.isArray(row.passed)))
    .map(({ round, winner }) => [round, winner?.id]));
  const views = [...model.rounds.flatMap(round => round.candidates), ...(model.d ? [model.d] : [])];
  const saved = new Map<string, any>((experiment?.candidates ?? []).map((row: any) => [row.id, row]));
  const result = evaluation.result;
  const baseline: Run = {
    id: evaluation.id, round: 0, letter: "", name: "Baseline", config: evaluation.config,
    score: typeof result?.total === "number" && typeof result?.bad_case_count === "number" ? result.total - result.bad_case_count : null,
    total: result?.total ?? null, p50: result?.metrics?.latency_p50_seconds ?? result?.gates?.gates?.find((gate: any) => gate.metric === "latency_p50_seconds")?.actual ?? null,
    status: evaluation.status, complete: evaluation.status === "completed" && result?.evaluation_complete !== false && !result?.technical_failed,
    qualified: null, gates: result?.gates, runId: evaluation.id,
  };
  const runs: Run[] = views.map(view => {
    const row = entries.get(view.id), raw = saved.get(view.id), reasoning = raw?.reasoning;
    const labels = row?.labels ?? raw?.result?.strategy126c_labels;
    const targets = reasoning?.observed_evidence ?? reasoning?.target_bad_cases ?? reasoning?.predicted_fixed_question_ids;
    return {
      id: view.id, round: view.round, letter: view.label, name: `Candidate ${view.label}`,
      score: row?.passed?.length ?? view.correct, total: view.total, p50: view.p50,
      qualified: labels?.qualified ?? view.qualified, complete: view.complete, status: raw?.status,
      passed: row?.passed, gates: row?.gates ?? raw?.result?.gates, config: row?.config ?? raw?.config,
      runId: raw?.result?.evaluation_run_id, parentId: row?.parent_id ?? reasoning?.parent_id,
      comparison: labels?.vs_baseline ?? (Array.isArray(raw?.result?.all_fixed_question_ids) && Array.isArray(raw?.result?.new_regression_question_ids)
        ? { fixed: raw.result.all_fixed_question_ids, broken: raw.result.new_regression_question_ids } : undefined),
      fromParent: labels?.vs_parent,
      fromWinner: labels?.vs_winner,
      remainingIds: Array.isArray(raw?.result?.continued_failure_question_ids) ? raw.result.continued_failure_question_ids : undefined,
      changes: row?.changes ?? reasoning?.changed_parameters ?? reasoning?.changes,
      targets: Array.isArray(targets) ? targets.filter((id: unknown) => typeof id === "string") : undefined,
      predicted: Array.isArray(reasoning?.predicted_fixed_question_ids) ? reasoning.predicted_fixed_question_ids.filter((id: unknown) => typeof id === "string") : undefined,
      hypothesis: typeof reasoning?.hypothesis === "string" ? reasoning.hypothesis : undefined,
    };
  });
  const byId = new Map([baseline, ...runs].map(run => [run.id, run]));
  const rounds: WorkbenchRound[] = model.rounds.map(({ round, candidates }) => {
    const review = strategy?.rounds?.[round]?.review;
    const winnerId = review?.winner_id || adoptions.get(round);
    const items = candidates.flatMap(candidate => byId.get(candidate.id) ?? []);
    const parents = new Set(items.map(item => item.parentId).filter(Boolean));
    const previous = strategy?.rounds?.[round - 1]?.review?.winner_id || adoptions.get(round - 1);
    const parentId = previous || (parents.size === 1 ? [...parents][0] : undefined);
    return {
      round, candidates: items, parent: (parentId && byId.get(parentId)) || (round === 1 ? baseline : undefined),
      winner: byId.get(winnerId) ?? (review && !winnerId ? baseline : undefined),
      reviewed: Boolean(review || winnerId),
      next: review?.next, remaining: review?.remaining_tools && typeof review.remaining_tools === "object" ? Object.keys(review.remaining_tools) : undefined,
      trigger: review?.d_trigger, analysis: review, plan: strategy?.rounds?.[round]?.plan,
    };
  });
  const d = model.d ? byId.get(model.d.id) : undefined;
  const reasoning = d && saved.get(d.id)?.reasoning;
  const dParent = d && byId.get(d.parentId || reasoning?.winner_id);
  const dSources = Object.entries(reasoning?.sources ?? {}).flatMap(([key, id]) => {
    const run = typeof id === "string" ? byId.get(id) : undefined;
    return run ? [{ key, run }] : [];
  });
  const tuningKey = reasoning?.tuning?.parameter;
  const dAdopted = d && (strategy?.final?.winner_id === d.id || entries.get(d.id)?.labels?.promoted === true);
  return { baseline, runs, rounds, byId, d, dAdopted, dParent, dSources, tuningKey: typeof tuningKey === "string" ? tuningKey : undefined,
    dPlan: (d && strategy?.rounds?.[d.round]?.d) as RoundPlan | undefined,
    dAnalysis: (d && strategy?.rounds?.[d.round]?.d_review) as RoundAnalysis | undefined,
    trigger: (reasoning?.d_trigger ?? rounds.find(round => round.round === d?.round)?.trigger) as DTrigger | undefined,
    budget: model.budget, ledger };
}

export type WorkbenchData = ReturnType<typeof workbenchData>;

export function previousRun(data: WorkbenchData, run: Run) {
  return run.letter === "D" ? data.dParent : data.rounds.find(item => item.round === run.round)?.parent;
}

export function regressionCounts(baseline: Run, run: Run) {
  if (!baseline.complete || !run.complete || baseline.total == null || baseline.score == null || run.total !== baseline.total
    || !deltaComplete(run.comparison)) return;
  const { fixed, broken } = run.comparison;
  const counts = [baseline.score - broken.length, fixed.length, broken.length, baseline.total - baseline.score - fixed.length] as const;
  if (counts.some(value => value < 0) || counts[0] + counts[1] !== run.score) return;
  return counts;
}

export function remainingAnalysis(reviews: (RoundAnalysis | undefined)[], id: string) {
  const questionNumber = shortId(id).match(/^Q(\d+)$/)?.[1];
  if (!questionNumber) return {};
  const reason = reviews.find(review => review?.boundaries?.[id]?.reason)?.boundaries?.[id]?.reason;
  const savedNote = reviews.flatMap(review => review?.actions ?? [])
    .filter(action => action.action === "engineering" && typeof action.reason === "string")
    .flatMap(action => action.reason!.split(/(?:CSV-(?:\d+-)?|Q)(?=\d{1,3}(?:[：:]|\s|的))/))
    .find(part => new RegExp(`^${questionNumber}(?:[：:]|\\s|的).+建议`).test(part));
  const direction = savedNote?.split("建议").at(-1)?.split(/[。；]/)[0]?.split("，或").at(-1)?.replace(/，属.+$/, "").trim();
  const rank = reason?.match(/重排第\s*(\d+)\s*位/)?.[1];
  const problem = rank ? `证据排第 ${rank} 位，没交给模型`
    : reason?.includes("重排记录里无此证据") ? "重排未保留关键证据"
    : reason?.includes("候选池和 Final 均缺少") ? "候选池没找到关键证据" : "查看保存的根因";
  return { problem, direction, original: reason };
}

export function dComposition(data: WorkbenchData) {
  const { d, dParent, dSources, tuningKey } = data;
  if (!d) return;
  const merged = dSources.flatMap(({ key, run }) => changeTags({ [key]: d.changes?.[key] }, dParent?.config).map(tag => `${shortName(run)} 实测过的 ${tag}`));
  const tuning = tuningKey ? changeTags({ [tuningKey]: d.changes?.[tuningKey] }, dParent?.config)[0] : undefined;
  const sourceBreaks = [...new Set(dSources.flatMap(({ run }) => run.fromWinner?.broken ?? []))].sort();
  return { merged, tuning, sourceBreaks, recovered: sourceBreaks.filter(id => d.passed?.includes(id)) };
}
