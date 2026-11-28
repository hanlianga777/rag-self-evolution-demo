/* 保存评测结构的精简样本，仅供测试。 */
const gate = (metric: string, actual: number, threshold: number, operator: "<=" | ">=", passed: boolean) => ({ metric, actual, threshold, operator, passed, status: passed ? "PASS" : "FAIL" });
const gates = (p50: number, p99: number, safe: number) => ({ gates: [
  gate("safe_rejection_rate", safe, 95, ">=", safe >= 95),
  gate("latency_p50_seconds", p50, 25, "<=", p50 <= 25),
  gate("latency_p99_seconds", p99, 60, "<=", p99 <= 60),
] });
const id = (round: number, label: string) => `EXP-20261105143048349606-R${round}-${label}`;
const q = (...n: number[]) => n.map(x => `CSV-20261101100758945425-${String(x).padStart(2, "0")}`);

function candidate(round: number, label: string, direction: string, changed: Record<string, unknown>, fixed: number[], broken: number[], p50: number, p99: number, safe: number, bad: number, qualified: boolean) {
  return { id: id(round, label), status: "evaluated", reasoning: { round, candidate_label: label, direction, changed_parameters: changed },
    result: { evaluation_complete: true, total: 50, bad_case_count: bad, all_fixed_question_ids: q(...fixed), new_regression_question_ids: q(...broken), gates: gates(p50, p99, safe), qualification: { qualified } } };
}

export const sampleBaselineConfig = { candidate_k: 12, top_k: 4, generation_thinking: "max", multi_query: false, query_rewrite: false, hybrid_alpha: 0.5, prompt_strategy: "Grounded" };

export const sampleExperiment = {
  evaluation_budget: { used: 10, max: 12 },
  result: { report_confirmation: { winner_id: id(3, "C") } },
  candidates: [
    { id: "EXP-20261105143048349606-D", status: "evaluated", reasoning: { candidate_label: "D", winner_id: id(3, "C"), changed_parameters: { candidate_k: 24, generation_thinking: "high", top_k: 6 } },
      result: { evaluation_complete: true, total: 50, bad_case_count: 2, all_fixed_question_ids: q(4, 24, 29, 38), new_regression_question_ids: [], gates: gates(8.105, 36.735, 100), qualification: { qualified: true } } },
    candidate(1, "A", "检索召回增强", { candidate_k: 24, multi_query: 2 }, [24, 29, 38], [7], 19.427, 86.548, 100, 4, false),
    candidate(1, "B", "排序与过滤", { hybrid_alpha: 0.3 }, [38], [1, 7, 17, 20, 23, 37, 41], 14.944, 65.614, 90, 12, false),
    candidate(1, "C", "效率（降档 + 检索补偿）", { generation_thinking: "high", top_k: 6 }, [4, 6], [15, 17, 43], 7.568, 29.989, 90, 7, false),
    candidate(2, "A", "检索召回增强", { query_rewrite: true }, [38], [13, 17, 46], 15.675, 52.66, 100, 8, false),
    candidate(2, "B", "排序与过滤", { top_k: 6 }, [4, 6, 38], [17, 37, 46], 18.642, 64.814, 90, 6, false),
    candidate(2, "C", "效率（降档 + 检索补偿）", { generation_thinking: "high", multi_query: 2 }, [24, 38], [7, 13, 17], 9.733, 27.033, 100, 7, false),
    candidate(3, "A", "检索召回增强", { multi_query: 2 }, [24], [13, 30, 37], 16.896, 75.551, 90, 8, false),
    candidate(3, "B", "回答策略", { prompt_strategy: "Tiered" }, [38], [7, 47], 13.581, 54.198, 100, 7, false),
    candidate(3, "C", "效率（降档 + 检索补偿）", { candidate_k: 24, generation_thinking: "high" }, [24, 29, 38], [], 6.724, 22.596, 100, 3, true),
  ],
};
