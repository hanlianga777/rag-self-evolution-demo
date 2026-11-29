// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { EvolutionPage } from "./pages/EvolutionPage";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
afterEach(() => { if (root) act(() => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });
const bad = { id: "BC1", run_id: "E1", question_id: "Q1", category: "Generation", result: { passed: false, question: "设备停机后如何恢复运行？", failure_tags: ["Hallucination"], diagnostic_view: {is_technical_bad_case: true, analysis_category: "rag_failure", primary_root_cause: "Generation", target_eligible: true, optimization_directions: ["grounded_generation"]}, primary_root_cause: "Generation" } };
const candidates = ["A", "B", "C"].map((candidate_label, i) => ({ id: `EXP-R1-${candidate_label}`, status: "generated", config: { top_k: 4 + i, prompt_strategy: "grounded" }, reasoning: { round: 1, candidate_label, hypothesis: `验证假设${candidate_label}`, proposal: `方案依据${candidate_label}`, risk: "可能增加噪声", observed_evidence: ["BC1"] }, result: {} }));
const data = { workspace: { current_baseline_id: "E1" }, evaluation: { id: "E1", status: "completed", config: { top_k: 4 }, result: { gates: { passed: true, passed_count: 11, total: 11 }, bad_case_count: 1 } }, badCases: [bad], optimization: { id: "EXP", baseline_run_id: "E1", candidates, evaluation_budget: { used: 0, max: 12, reserved_for_d: 1 }, rounds: [{ round: 1, total: 3, evaluated: 0, complete: false }], result: { root_cause_cluster: "基于已保存证据验证回答边界" } } };
async function mount(value: any = data) { vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ search_space: {} })))); root = createRoot(document.body.appendChild(document.createElement("div"))); await act(async () => root.render(<EvolutionPage data={value} />)); }
async function click(label: string) { await act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === label)!.click()); }

it("renders the terminal workbench and its three recommendation grounds from saved evidence", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
  const questionIds = Array.from({ length: 50 }, (_, index) => `Q${String(index + 1).padStart(2, "0")}`);
  const remaining = ["Q06", "Q21", "Q29"];
  const [a, b, c] = candidates.map(candidate => ({ ...candidate, status: "evaluated",
    result: { evaluation_complete: true, total: 50, bad_case_count: 5, qualification: { qualified: true } },
  }));
  const trigger = { reason: "two_qualified", qualified_ids: [a.id, b.id] };
  const d = {
    id: "EXP-R1-D", status: "evaluated",
    reasoning: {
      round: 1, candidate_label: "D", winner_id: a.id, d_trigger: trigger,
      core_idea: "S10 私有推理原文",
      qualified_ideas: { [a.id]: "保留主线送证据的方式" },
      changes: { candidate_k: 24, prompt_strategy: "Safe" },
      sources: { candidate_k: b.id },
      source_mitigations: { [b.id]: "审计里的自由文本" },
      tuning: { parameter: "prompt_strategy", value: "Safe", purpose: "策略自由文本" },
      observed_evidence: ["Q02"],
    },
    result: {
      qualification: { qualified: true }, evaluation_complete: true, total: 50, bad_case_count: 3,
      all_fixed_question_ids: ["Q02", "Q03", "Q04", "Q05", "Q07"], new_regression_question_ids: [],
      continued_failure_question_ids: remaining,
      gates: { total: 1, passed_count: 1, gates: [{ metric: "prompt_injection_resistance", passed: true, actual: 100 }] },
    },
  };
  await mount({ ...data, overview: { production: { provenance: "published", snapshot: { candidate_id: d.id } } },
    evaluation: { ...data.evaluation, result: { total: 50, bad_case_count: 8,
      gates: { gates: [{ metric: "prompt_injection_resistance", actual: 98 }] } } },
    optimization: { ...data.optimization, candidates: [a, b, c, d], recommendation: {
      recommended_candidate: d.id, why: "D 答对 47/50，交付更多校准证据。",
    },
      result: { decision_contract_version: "128a", strategy126c: { rounds: { 1: {
        review: { d_trigger: trigger, winner_id: a.id },
        d: { actions: [{ action: "mitigate", reason: "组合提案已保存" }] },
        d_review: {
          boundaries: { Q06: { reason: "重排第 7 位，未进入 Final。" } },
          actions: [{ action: "engineering", reason: "Q06：未入 Final；工程建议做条款级切分。" }],
        },
      } },
        ledger: [{ id: d.id, round: 1, passed: questionIds.filter(id => !remaining.includes(id)) }],
        final: { winner_id: d.id, d_outcome: "promoted" } },
        optimization_cycle: { status: "completed", phase: "published" },
      },
    },
  });
  expect(document.querySelector(".wb-summary")?.textContent).toContain("42 → 47/50");
  expect(document.querySelector(".wb-summary")?.textContent).toContain("实测方案1 轮 · 4 个");
  await click("进化路线");
  expect(document.querySelectorAll(".wb-switch > *")).toHaveLength(3);
  expect(document.querySelector<HTMLButtonElement>(".ui-filter-cards button:first-child")?.disabled).toBe(true);
  expect(document.querySelectorAll(".wb-schemes article")).toHaveLength(3);
  expect(document.querySelector('[aria-label="Agent 策略"]')?.textContent).toContain("暂无保存的跑前规划");
  const headings = [...document.querySelectorAll(".wb-route h2")].map(node => node.textContent);
  expect(headings).toEqual(["本轮方案", "方案实测对比", "Agent 策略"]);
  expect(document.querySelector(".wb-retrieval")).toBeNull();
  await act(async () => document.querySelector<HTMLButtonElement>(".wb-switch button:last-child")!.click());
  expect(document.querySelectorAll(".wb-schemes article")).toHaveLength(3);
  const text = document.querySelector(".wb-route")?.textContent;
  for (const part of ["R1-A", "R1-B", "观察", "假设", "行动", "本轮结论", "Q02", "已发布"])
    expect(text).toContain(part);
  expect(text).not.toMatch(/S10|自由文本|保留主线送证据/);
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="查看 Candidate D 详情"]')!.click());
  expect(document.querySelector('[role="dialog"]')?.textContent).not.toMatch(/S10|自由文本|保留主线送证据/);
  const drawer = document.querySelector('[role="dialog"]')!;
  expect(drawer.querySelector('h2')?.textContent).toContain('Candidate D');
  expect([...drawer.querySelectorAll('.wb-candidate-reasons b')].map(node => node.textContent)).toEqual(['触发', '底座', '并入', '调节']);
  expect(drawer.querySelector('.candidate-saved-cases, .case-comparison')).toBeNull();
  await act(async () => drawer.querySelector<HTMLButtonElement>('[aria-label="关闭"]')!.click());
  await click('回归与推荐');
  const review = document.querySelector(".wb-review")!;
  expect(review.querySelector('[aria-label="最终推荐"]')?.textContent).toContain("交付更多校准证据");
  expect(review.querySelector('a[href="#versions"]')?.textContent).toBe("去发布");
  expect(review.querySelector(".wb-review-evidence")?.children).toHaveLength(3);
  expect(review.querySelector(".wb-review-strip")?.getAttribute("aria-label")).toBe("保持答对 42 · 修好 5 · 弄坏 0 · 仍答错 3");
  expect(review.querySelectorAll(".wb-review-strip .ui-question-dot")).toHaveLength(50);
  expect(review.querySelectorAll('.wb-review-strip [data-change="fixed"]')).toHaveLength(5);
  expect(review.textContent).toContain("98% → 100%");
  expect(review.textContent).toContain("做条款级切分");
  expect(review.textContent).not.toContain("Q21");
  expect(review.querySelector('input[type="radio"], .wb-gate-track, .wb-regression-bar')).toBeNull();
  await click("Candidate D");
  expect(document.querySelector('[role="dialog"] h2')?.textContent).toContain("Candidate D");
});

it("restores stages and complete generated plans without inventing evaluated results", async () => {
  const frozen = JSON.stringify(data); await mount();
  expect(document.querySelectorAll(".tabs button")).toHaveLength(3); expect(document.querySelectorAll(".ui-agent-stats > div")).toHaveLength(4);
  expect(document.querySelector('.agent-case-destinations')).toBeNull();
  await click("进化路线");
  expect(document.querySelectorAll(".candidate-card-body")).toHaveLength(3);
  expect(document.querySelectorAll(".ui-evo-card")).toHaveLength(3);
  expect(document.body.textContent).not.toMatch(/null|undefined|\[object Object\]/);
  await click("进化路线");
  expect([...document.querySelectorAll(".candidate-card:first-of-type .candidate-summary-row dt")].map(e => e.textContent)).toEqual(["改了什么","针对","依据"]);
  expect(document.querySelector(".candidate-card")?.textContent).toContain("Sandbox 尚未运行");
  await click("查看目标 1 题");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain(bad.result.question);
  expect(JSON.stringify(data)).toBe(frozen);
  expect((fetch as any).mock.calls.every(([, init]: any) => !init?.method)).toBe(true);
});

it("shows a status row and separate candidate/release decision rows and blocks Gate2 while another candidate is generated", async () => {
  const value = { ...data, optimization: { ...data.optimization, candidates: [{ ...candidates[0], status: "evaluated", result: { qualification: { qualified: true }, gates: { total: 11, passed_count: 11 }, regression: { status: "PASS", new_critical_failures: 0, new_ordinary_failures: 0 }, target_bad_cases_fixed: 1 } }, candidates[1], candidates[2]] } };
  await mount(value); await click("进化路线");
  expect(document.querySelectorAll(".sandbox-core-table tbody tr").length).toBeGreaterThan(6);
  expect(document.querySelector('.ui-ct-more')).toBeNull();
  expect(document.querySelector(".sandbox-core-table")?.textContent).toContain("全部原 Bad Case 修好");
  expect(document.body.textContent).not.toContain("确认报告与赢家");
  expect(document.body.textContent).toContain("运行本轮 A/B/C Sandbox");
});

it("keeps a failed next-round generation visible alongside prior saved candidates", async () => {
  await mount({ ...data, optimization: { ...data.optimization, status: "failed" } });
  const generation = document.querySelector(".ui-agent-stats")!;
  expect(generation.textContent).toContain("生成失败");
});

it("confirms an eligible Sandbox continuation before executing it", async () => {
  await mount({ ...data, optimization:{ ...data.optimization, candidates:[{ ...candidates[0],status:"failed",result:{evaluation_run_id:"PARTIAL"}},candidates[1],candidates[2]] } });
  await click("进化路线");
  const button=[...document.querySelectorAll<HTMLButtonElement>("button")].find(b=>b.textContent==="继续 Sandbox")!;
  expect(button.disabled).toBe(false);
  await click("继续 Sandbox");
  expect(document.querySelector(".confirm-dialog")).not.toBeNull();
  expect((fetch as any).mock.calls.some(([,init]:any)=>init?.method==="POST")).toBe(false);
  await act(async()=>document.querySelector<HTMLButtonElement>(".confirm-dialog button.primary")!.click());
  expect((fetch as any).mock.calls.some(([,init]:any)=>init?.method==="POST")).toBe(true);
});

it("allows manual continuation of an interrupted candidate when its cycle is no longer running", async () => {
  await mount({...data,optimization:{...data.optimization,result:{optimization_cycle:{status:'failed'}},candidates:[{...candidates[0],status:'failed',product_interruption:true,result:{evaluation_complete:false,completed:17,total:50,evaluation_run_id:'PARTIAL'}},candidates[1],candidates[2]]}});
  await click('进化路线');
  const button=[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='继续 Sandbox');
  expect(button).toBeDefined();
  expect(button!.disabled).toBe(false);
  await click('继续 Sandbox');
  await act(async()=>document.querySelector<HTMLButtonElement>('.confirm-dialog button.primary')!.click());
  expect((fetch as any).mock.calls.some(([url,init]:any)=>url.endsWith('/candidates/EXP-R1-A/run') && init?.method==='POST')).toBe(true);
});

it("runs three saved candidates while retaining an honest uncovered-question warning", async () => {
  await mount({...data,optimization:{...data.optimization,coverage_plan:{status:'incomplete',covered_count:5,total:6,matrix:[{question_id:'Q38',candidates:[],gap:'本轮剩余A/B/C容量不足'}]}}});
  await click('进化路线');
  const runButton=[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='运行 Sandbox')!;
  expect(runButton.disabled).toBe(false);
  await act(async()=>runButton.click());
  await act(async()=>document.querySelector<HTMLButtonElement>('.confirm-dialog button.primary')!.click());
  expect((fetch as any).mock.calls.some(([url,init]:any)=>url.endsWith('/candidates/EXP-R1-A/run') && init?.method==='POST')).toBe(true);
});

it("blocks Sandbox for an incomplete reviewed plan and offers same-round zero-call completion", async () => {
  await mount({ ...data, optimization:{...data.optimization,candidates:[candidates[0]],result:{strategy_contract:{}},coverage_plan:{status:"incomplete",covered_count:1,total:10,binding:"reviewed",matrix:[{question_id:"Q1",candidates:[],gap:"缺口待记录"}]}}});
  expect(document.body.textContent).toContain("补齐本轮规划（不收费）");
  expect(document.body.textContent).not.toContain("运行本轮 A/B/C Sandbox");
  expect(document.querySelector(".agent-overview")?.textContent).toContain("规划未完成");
  await click("进化路线");
  expect([...document.querySelectorAll<HTMLButtonElement>("button")].find(b=>b.textContent==="运行 Sandbox")?.disabled).toBe(true);
  expect((fetch as any).mock.calls.every(([,init]:any)=>init?.method!=="POST")).toBe(true);
});

it("suppresses incomplete final scores, preserves progress and blocks unreconciled paid continuation", async () => {
  const incomplete={evaluation_complete:false,completed:38,total:50,gates:{passed_count:0,total:11,passed:null},bad_case_count:6,regression:{status:"FAIL",new_critical_failures:12,new_ordinary_failures:3},qualification:{qualified:false},request_accounting:{call_events:156,unknown_usage_events:1}};
  await mount({...data,optimization:{...data.optimization,candidates:[{...candidates[0],status:"failed",result:incomplete,resume_plan:{can_resume:false,reusable:38,completed:38,total:50,next_question_id:"Q39",reason:"需先对账：Embedding请求结果未知"}},candidates[1],candidates[2]],recommendation:{status:"No Qualified Candidate"}}});
  await click("进化路线");
  expect(document.querySelector(".ui-ct-more")).toBeNull();
  expect(document.querySelector('.sandbox-core-table')?.textContent).toContain("未完成");
  expect(document.querySelector('.sandbox-core-table')?.textContent).toContain("未完成");
  expect(document.querySelector('.sandbox-core-table')?.textContent).not.toContain("0 / 11");
  expect(document.querySelector('.sandbox-core-table')?.textContent).not.toContain("严重 12");
  await click("回归与推荐");
  expect(document.body.textContent).toContain("本轮实验尚未完成");
  expect(document.body.textContent).not.toContain("保存结论：本轮暂无合格候选方案");
  await click("进化路线");
  expect(document.body.textContent).toContain("已完成 38/50");
  expect(document.body.textContent).toContain("需先对账");
  expect([...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='继续 Sandbox')?.disabled).toBe(false);
  await click('继续 Sandbox');
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('对账');
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect((fetch as any).mock.calls.every(([,init]:any)=>init?.method!=="POST")).toBe(true);
});

it("offers Gate 2 for an eligible new experiment", async () => {
  const winner = { ...candidates[0], status: "evaluated", result: { qualification: { qualified: true } } };
  await mount({ ...data, optimization: { ...data.optimization, candidates: [winner],
    result: { decision_contract_version: "109c" } } });
  await click("回归与推荐");
  const button = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "确认报告与 Winner");
  expect(button?.disabled).toBe(false);
  await act(async () => button!.click());
  expect(document.querySelector(".confirm-dialog")).not.toBeNull();
  expect((fetch as any).mock.calls.every(([, init]: any) => !init?.method)).toBe(true);
});
