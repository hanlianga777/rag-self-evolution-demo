// @vitest-environment jsdom
import { openRetainedHistory } from './retained-history-test-fixture';
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { AssistantPage } from "./pages/AssistantPage";
import { ExperimentPage } from "./pages/ExperimentPage";
import { GovernancePage } from "./pages/GovernancePage";
import { OperationProvider } from "./operation";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ""; localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("sends an example card directly, shows inline waiting and renders the answer", async () => {
  let respond!: (value: Response) => void;
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => { respond = resolve; })));
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider restore={false}><AssistantPage examples={[{label:"正常问答",question:"冻结正向示例"}]} badCases={[]} onOpenBadCase={() => {}} onOpenCitation={() => {}} onOpenDocument={() => {}} /></OperationProvider>));
  const send = () => document.querySelector<HTMLButtonElement>(".chat-composer button")!;
  expect(send().disabled).toBe(true);
  vi.useFakeTimers();
  try {
    await act(async () => document.querySelector<HTMLButtonElement>(".empty-chat button")!.click());
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/api/preview/stream"),
      expect.objectContaining({ method: "POST", body: JSON.stringify({ question: "冻结正向示例" }) }));
    expect(document.querySelector(".chat-message.user")?.textContent).toBe("冻结正向示例");
    expect(document.querySelector<HTMLInputElement>(".chat-composer input")!.value).toBe("");
    expect(send().getAttribute("aria-label")).toBe("停止");
    expect(document.querySelector(".thinking-message")?.textContent).toContain("思考中…");
    expect(document.querySelector(".thinking-message")?.textContent).toContain("已等待 0.0 秒");
    await act(async () => { await vi.advanceTimersByTimeAsync(2200); });
    expect(document.querySelector(".thinking-message")?.textContent).toContain("已等待 2.2 秒");
    expect(document.querySelector(".ui-run")).toBeNull();
    await act(async () => respond(new Response('data: '+JSON.stringify({type:'done',result:{ baseline: { answer: "完整回答内容", sources: [], evidence: [] }, model: "DeepSeek", mode: "live" }})+'\n\n', { status: 200 })));
    expect(document.querySelector(".thinking-message")).toBeNull();
    expect(document.querySelector(".chat-message.assistant .comparison-body")?.textContent).toBe("完");
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  } finally { vi.useRealTimers(); }
  expect(document.querySelector(".thinking-message")).toBeNull();
  expect(document.body.textContent).toContain("完整回答内容");
  expect(document.querySelector(".typing-cursor")).toBeNull();
  expect(document.querySelector(".message-list")?.textContent).not.toContain("未采集");
  expect(document.querySelector(".message-list")?.textContent).not.toContain("查看回答审计");
  await act(async () => root.unmount());
});

it("stops the current chat request without an error or a stale answer", async () => {
  let respond!: (value: Response) => void;
  const fetcher = vi.fn((_url: string, _init?: RequestInit) => new Promise<Response>(resolve => { respond = resolve; }));
  vi.stubGlobal("fetch", fetcher);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<AssistantPage examples={[{label:"正常问答",question:"冻结正向示例"}]} badCases={[]} onOpenBadCase={() => {}} onOpenCitation={() => {}} />));
  const button = () => document.querySelector<HTMLButtonElement>(".chat-composer button")!;
  await act(async () => document.querySelector<HTMLButtonElement>(".chat-example")!.click());
  const signal = fetcher.mock.calls[0][1]?.signal;
  expect(signal?.aborted).toBe(false);
  await act(async () => button().click());
  expect(signal?.aborted).toBe(true);
  expect(button().getAttribute("aria-label")).toBe("发送");
  expect(button().disabled).toBe(true);
  await act(async () => respond(new Response('data: '+JSON.stringify({type:'done',result:{baseline:{answer:"旧请求回答"}}})+'\n\n')));
  expect(document.querySelector(".message-list")?.textContent).not.toMatch(/旧请求回答|回答失败|思考中/);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
});

it("shows Before result without waiting for After and keeps a one-sided failure local", async () => {
  let baseline!: (value: Response) => void;
  let candidate!: (value: Response) => void;
  vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => new Promise<Response>(resolve => { if (JSON.parse(String(init?.body)).scheme_id === "baseline") baseline = resolve; else candidate = resolve; })));
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider restore={false}><ExperimentPage data={{ workspace: { current_baseline_id: "EVAL-1" }, evaluation: { id: "EVAL-1" }, versions: [{ id: "PROD-C", status: "active", provenance: "published", snapshot: { candidate_id: "EXP-R1-C", human_release: { decision: "approved" } } }] }} onOpenCitation={() => {}} /></OperationProvider>));
  await act(async () => { const textarea = document.querySelector("textarea")!; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "测试"); textarea.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => document.querySelector<HTMLButtonElement>(".query-action button")!.click());
 await act(async()=>document.querySelector<HTMLButtonElement>('.confirm-dialog .primary')!.click());
  expect(document.querySelectorAll(".experiment-answer-card .running")).toHaveLength(2);
  expect(document.querySelector(".ui-run")).toBeNull();
  await act(async () => baseline(new Response(JSON.stringify({ answer: "Baseline 答案", version: "EVAL-1", latency_ms: 100, evidence: [] }), { status: 200 })));
  expect(document.querySelectorAll(".experiment-answer-card")[0].textContent).toContain("Baseline 答案");
  expect(document.querySelectorAll(".experiment-answer-card")[1].textContent).not.toContain("Baseline 答案");
  await act(async () => candidate(new Response(JSON.stringify({ detail: "候选不可用" }), { status: 503 })));
  expect(document.querySelectorAll(".experiment-answer-card")[0].textContent).not.toContain("预览失败");
  expect(document.querySelectorAll(".experiment-answer-card")[1].textContent).toContain("候选不可用");
  await act(async () => root.unmount());
});

it("restores Generation counters inline without creating partial candidates", async () => {
  const run = { id: "GGEN-live", status: "qc", created_at: new Date(Date.now() - 2000).toISOString(), question_ids: [], artifacts: { hard_validation: { progress: { stage: "qc", completed_slots: 20, total_slots: 20, probe_completed: 20, qc_completed: 13, qc_skipped: 7 } } } };
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify(run), { status: 200 }))));
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider restore={false}><GovernancePage data={{ generationRuns: [run], dataset: [] }} /></OperationProvider>));
  await openRetainedHistory();
  expect([...document.querySelectorAll('button')].some(b=>b.textContent==='查看审计')).toBe(false);
  expect(document.querySelector(".run-summary")?.textContent).toContain("QC 跳过 7");
  expect(document.querySelector(".run-summary")?.textContent).toContain("已处理");
  expect(document.querySelectorAll(".review-table tbody button")).toHaveLength(0);
  expect(document.querySelector(".ui-run")).toBeNull();
  await act(async () => root.unmount());
});
