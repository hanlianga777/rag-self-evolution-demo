// @vitest-environment jsdom
import { act, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { OperationProvider, useOperation } from "./operation";
import { DrawerShell } from "./components/Dialog";
import { SettingsPage } from "./pages/SettingsPage";

// React's DOM act() needs this flag when tests dispatch real button clicks.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ""; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("tracks a Sandbox start and its persisted run in one operation", async () => {
  function Harness() {
    const operation = useOperation();
    return <><button onClick={() => void operation.startEvaluation("Candidate C · Sandbox", async () => ({ id: "EVAL-C" }), "C-1")}>运行</button><span data-testid="operation-count">{operation.operations.length}</span><span data-testid="run-id">{operation.operations[0]?.runId}</span></>;
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider restore={false}><Harness /></OperationProvider>));
  await act(async () => document.querySelector("button")!.click());
  expect(document.querySelector('[data-testid="operation-count"]')?.textContent).toBe("1");
  expect(document.querySelector('[data-testid="run-id"]')?.textContent).toBe("EVAL-C");
  expect(document.querySelectorAll(".ui-run")).toHaveLength(1);
  await act(async () => root.unmount());
});

it("keeps the operation controls inside an open modal drawer", async () => {
  function Harness() {
    const operation = useOperation();
    const [open, setOpen] = useState(false);
    return <><button onClick={() => setOpen(true)}>打开审核</button><DrawerShell open={open} onOpenChange={setOpen} title="候选题审核"><button onClick={() => operation.fail(operation.start("局部修订"), new Error("校验失败"))}>触发失败</button></DrawerShell></>;
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider restore={false}><Harness /></OperationProvider>));
  await act(async () => document.querySelector<HTMLButtonElement>("button")!.click());
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "触发失败")!.click());
  const dialog = document.querySelector("[role=dialog]")!;
  expect(dialog.contains(document.querySelector(".ui-run"))).toBe(true);
  expect(dialog.textContent).not.toContain("Operation ID");
  await act(async () => document.querySelector<HTMLButtonElement>("[aria-label='最小化运行状态']")!.click());
  expect(document.querySelector(".ui-run")).toBeNull();
  expect(document.querySelector("[role=dialog]")).not.toBeNull();
  await act(async () => root.unmount());
});

it("shows an actual pending action and keeps its human failure summary", async () => {
  let reject!: (reason: Error) => void;
  const pending = new Promise<void>((_, fail) => { reject = fail; });
  function Harness() { const operation = useOperation(); return <button onClick={() => void operation.run("保存人工判定", () => pending).catch(() => {})}>执行</button>; }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => { root.render(<OperationProvider restore={false}><Harness /></OperationProvider>); });
  await act(async () => { document.querySelector("button")!.click(); });
  expect(document.body.textContent).toContain("保存人工判定");
  expect(document.querySelector("[role=status]")?.textContent).toContain("运行中");
  await act(async () => reject(new Error("SQLite detail")));
  expect(document.querySelector("[role=alert]")?.textContent).toContain("执行失败");
  expect(document.body.textContent).toContain("运行遇到问题，请稍后重试");
  expect(document.body.textContent).not.toContain("SQLite detail");
  await act(async () => root.unmount());
});

it("does not restore a Golden Generation toast for a running or recoverable run", async () => {
  const running = { id: "GGEN-1", status: "generating", artifacts: { hard_validation: { progress: { stage: "generating", completed_slots: 8, total_slots: 20, slot: "Q08", attempt: 1 } } } };
  const pending = { id: "GGEN-partial", status: "needs_regeneration" };
  const fetcher = vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(url.endsWith("generation-runs") ? [running, pending] : []), { status: 200 })));
  vi.stubGlobal("fetch", fetcher);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => { root.render(<OperationProvider><span>页面</span></OperationProvider>); });
  expect(document.querySelector(".ui-run")).toBeNull();
  expect(fetcher.mock.calls.some(([url]) => url.endsWith("generation-runs"))).toBe(false);
  await act(async () => root.unmount());
});

it("uses persisted evaluation cases for progress while short operations complete", async () => {
  const evaluation = { id: "EVAL-1", status: "running", dataset_snapshot_json: JSON.stringify({ question_ids: ["Q1", "Q2", "Q3"] }), cases: [{ question_id: "Q1" }] };
  vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(new URL(url).pathname.endsWith("/api/evaluations") ? [evaluation] : new URL(url).pathname.endsWith("EVAL-1") ? evaluation : []), { status: 200 }))));
  let finish!: () => void;
  function Harness() { const operation = useOperation(); finish = () => operation.succeed(operation.start("短操作")); return <button onClick={finish}>执行短操作</button>; }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider><Harness /></OperationProvider>));
  await act(async () => await new Promise(resolve => setTimeout(resolve, 1100)));
  expect(document.body.textContent).toContain("1 / 3");
  await act(async () => document.querySelector("button")!.click());
  expect(document.body.textContent).toContain("已完成");
  await act(async () => await new Promise(resolve => setTimeout(resolve, 3200)));
  expect(document.body.textContent).toContain("1 / 3");
  await act(async () => root.unmount());
});

it("keeps a running operation visible while navigating without exposing reasoning", async () => {
  const pending = new Promise<void>(() => {});
  function Harness() {
    const operation = useOperation();
    const [page, setPage] = useState("概览");
    return <><span>{page}</span><button onClick={() => void operation.run("验证 Provider", () => pending)}>验证</button><button onClick={() => setPage("知识库")}>知识库</button></>;
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider restore={false}><Harness /></OperationProvider>));
  await act(async () => document.querySelectorAll("button")[0].click());
  await act(async () => document.querySelectorAll("button")[1].click());
  expect(document.body.textContent).toContain("知识库");
  expect(document.body.textContent).toContain("验证 Provider");
  expect(document.querySelector(".ui-run progress")).toBeNull();
  expect(document.querySelector(".operation-stack")).not.toBeNull();
  expect(document.body.textContent).not.toMatch(/思考过程|推理链|已完成 50%/);
  await act(async () => root.unmount());
});

it("shows up to three concurrent operations and minimizing one does not stop its tracking", async () => {
  let settle!: () => void;
  function Harness() {
    const operation = useOperation();
    settle = () => operation.succeed("second");
    return <button onClick={() => ["first", "second", "third", "fourth"].forEach(id => operation.start(id, { id }))}>开始</button>;
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider restore={false}><Harness /></OperationProvider>));
  await act(async () => document.querySelector("button")!.click());
  expect(document.querySelectorAll(".ui-run-pill")).toHaveLength(3);
  await act(async () => document.querySelectorAll<HTMLButtonElement>(".ui-run-pill").forEach(button => button.click()));
  expect(document.querySelectorAll(".ui-run")).toHaveLength(3);
  await act(async () => document.querySelector<HTMLButtonElement>("[aria-label='最小化运行状态']")!.click());
  expect(document.querySelectorAll(".ui-run")).toHaveLength(2);
  expect(document.querySelector(".ui-run-pill")?.textContent).toContain("second");
  await act(async () => settle());
  await act(async () => document.querySelector<HTMLButtonElement>(".ui-run-pill")!.click());
  expect(document.querySelector(".operation-stack")?.textContent).toContain("已完成");
  await act(async () => root.unmount());
});

it("keeps polling a persisted evaluation after its running bar is minimized", async () => {
  const evaluation = { id: "EVAL-live", status: "running", dataset_snapshot_json: JSON.stringify({ question_ids: ["Q1"] }), cases: [] };
  const fetcher = vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(new URL(url).pathname.endsWith("/api/evaluations") ? [evaluation] : evaluation), { status: 200 })));
  vi.stubGlobal("fetch", fetcher);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider><span>页面</span></OperationProvider>));
  await act(async () => document.querySelector<HTMLButtonElement>("[aria-label='最小化运行状态']")!.click());
  const before = fetcher.mock.calls.length;
  await act(async () => await new Promise(resolve => setTimeout(resolve, 1150)));
  expect(document.querySelector(".ui-run-pill")).not.toBeNull();
  expect(fetcher.mock.calls.length).toBeGreaterThan(before);
  await act(async () => root.unmount());
});

it("stops the elapsed clock when a short operation completes", async () => {
  let finish!: () => void;
  function Harness() { const operation = useOperation(); return <button onClick={() => { const id = operation.start("短任务"); finish = () => operation.succeed(id); }}>开始</button>; }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider restore={false}><Harness /></OperationProvider>));
  await act(async () => document.querySelector("button")!.click());
  await act(async () => await new Promise(resolve => setTimeout(resolve, 250)));
  await act(async () => finish());
  const completed = document.querySelector(".ui-run")?.textContent;
  await act(async () => await new Promise(resolve => setTimeout(resolve, 300)));
  expect(document.querySelector(".ui-run")?.textContent).toBe(completed);
  await act(async () => root.unmount());
});

it("keeps a minimized running bar tracked if that operation later fails", async () => {
  let fail!: () => void;
  function Harness() { const operation = useOperation(); return <button onClick={() => { const id = operation.start("后台任务"); fail = () => operation.fail(id, new Error("失败详情")); }}>开始</button>; }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider restore={false}><Harness /></OperationProvider>));
  await act(async () => document.querySelector("button")!.click());
  await act(async () => document.querySelector<HTMLButtonElement>("[aria-label='最小化运行状态']")!.click());
  expect(document.querySelector(".ui-run-pill")).not.toBeNull();
  await act(async () => fail());
  expect(document.querySelector(".ui-run-pill")?.textContent).toContain("后台任务");
  await act(async () => document.querySelector<HTMLButtonElement>(".ui-run-pill")!.click());
  expect(document.querySelector(".ui-run[role=alert]")?.textContent).toContain("执行失败");
  await act(async () => root.unmount());
});

it("shows the persisted QC stage and actual single-question counts", async () => {
  const run = { id: "REV-q15", status: "qc", stage: "qc", question_ids: ["Q15"], progress: { current: 1, total: 1 } };
  vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(new URL(url).pathname.endsWith("/api/evaluations") ? [] : new URL(url).pathname.endsWith("/api/governance/revisions") ? [run] : run), { status: 200 }))));
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider><span>页面</span></OperationProvider>));
  await act(async () => await new Promise(resolve => setTimeout(resolve, 1100)));
  const card = document.querySelector(".ui-run")!;
  expect(card.textContent).toContain("QC");
  expect(card.textContent).toContain("100%");
  expect(card.textContent).toContain("1 / 1");
  expect(card.querySelector("progress")).toBeNull();
  await act(async () => root.unmount());
});

it("marks a completed Revision only after the visible Candidate state refreshes", async () => {
  const running = { id: "REV-sync", status: "qc", stage: "qc", question_ids: ["Q07"], progress: { current: 0, total: 1 } };
  const completed = { ...running, status: "completed", stage: "completed", progress: { current: 1, total: 1 } };
  let finishRefresh!: () => void;
  const pending = new Promise<void>(resolve => { finishRefresh = resolve; });
  vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(new URL(url).pathname.endsWith("/api/evaluations") ? [] : new URL(url).pathname.endsWith("/api/governance/revisions") ? [running] : completed), { status: 200 }))));
  function Harness() {
    const operation = useOperation();
    const [state, setState] = useState("未运行");
    useEffect(() => {
      const refresh = async () => { await pending; setState("Probe 通过 · QC 通过 · 待人工审核"); };
      operation.registerCandidateRefresh(refresh);
      return () => operation.unregisterCandidateRefresh(refresh);
    }, [operation.registerCandidateRefresh, operation.unregisterCandidateRefresh]);
    return <span>{state}</span>;
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider><Harness /></OperationProvider>));
  await act(async () => await new Promise(resolve => setTimeout(resolve, 1100)));
  expect(document.body.textContent).toContain("正在同步 Candidate 状态");
  expect(document.querySelector(".ui-status")?.textContent).not.toBe("已完成");
  await act(async () => finishRefresh());
  expect(document.body.textContent).toContain("Probe 通过 · QC 通过 · 待人工审核");
  expect(document.body.textContent).toContain("已完成");
  await act(async () => root.unmount());
});

it("reports a completed Revision as unsynced when Candidate refresh fails", async () => {
  const running = { id: "REV-unsynced", status: "qc", stage: "qc", progress: { current: 0, total: 1 } };
  vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(new URL(url).pathname.endsWith("/api/evaluations") ? [] : new URL(url).pathname.endsWith("/api/governance/revisions") ? [running] : { ...running, status: "completed" }), { status: 200 }))));
  function Harness() {
    const operation = useOperation();
    useEffect(() => {
      const refresh = async () => { throw new Error("fixture network error"); };
      operation.registerCandidateRefresh(refresh);
      return () => operation.unregisterCandidateRefresh(refresh);
    }, [operation.registerCandidateRefresh, operation.unregisterCandidateRefresh]);
    return <span>候选题</span>;
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider><Harness /></OperationProvider>));
  await act(async () => await new Promise(resolve => setTimeout(resolve, 1100)));
  expect(document.querySelector(".ui-run[role=alert]")?.textContent).toContain("后台已完成，但候选题刷新失败");
  expect(document.querySelector(".ui-status")?.textContent).not.toBe("已完成");
  await act(async () => root.unmount());
});

it("uses real counts for paired Revision and hides technical details before minimizing its card", async () => {
  let run: any = { id: "REV-pair", status: "qc", stage: "qc", question_ids: ["Q1", "Q9"], progress: { current: 1, total: 2 } };
  vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(new URL(url).pathname.endsWith("/api/evaluations") ? [] : new URL(url).pathname.endsWith("/api/governance/revisions") ? [run] : run), { status: 200 }))));
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider><span>页面</span></OperationProvider>));
  await act(async () => await new Promise(resolve => setTimeout(resolve, 1100)));
  expect(document.querySelector(".ui-run")?.textContent).toContain("1 / 2");
  run = { ...run, status: "failed_quality", failed_stage: "qc", error: "DeepSeek 请求超时，请重试", error_detail: "The read operation timed out", runtime_attempts: [{ stage: "qc", attempt: 2, model: "deepseek-test" }] };
  await act(async () => await new Promise(resolve => setTimeout(resolve, 1100)));
  const card = document.querySelector(".ui-run[role=alert]")!;
  expect(card.textContent).toContain("DeepSeek 请求超时，请重试");
  expect(card.textContent).not.toMatch(/The read operation timed out|REV-pair|查看错误详情/);
  await act(async () => card.querySelector<HTMLButtonElement>("[aria-label='最小化运行状态']")!.click());
  expect(document.querySelector(".ui-run[role=alert]")).toBeNull();
  await act(async () => root.unmount());
});

it("keeps Provider operations out of Pipeline configuration", async () => {
  const fetcher = vi.fn(async (_url: string) => new Response(JSON.stringify({ config: {}, search_space: {} })));
  vi.stubGlobal("fetch", fetcher);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<SettingsPage data={{}} />));
  expect(document.querySelector(".provider-status-row")).toBeNull();
  expect(fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname).sort()).toEqual(["/api/pipeline"]);
  await act(async () => root.unmount());
});

it("stops a persisted evaluation once and keeps its saved progress", async () => {
  let resolve!: (value: Response) => void;
  const fetcher = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) => new Promise<Response>(done => { resolve = done; }));
  vi.stubGlobal("fetch", fetcher);
  function Harness() { const op = useOperation(); useEffect(() => { op.watchEvaluation("EVAL-stop", "Baseline Evaluation"); }, []); return null; }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider restore={false}><Harness /></OperationProvider>));
  const button = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "停止运行")!;
  await act(async () => { button.click(); });
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find(button=>button.textContent==="确认停止")!.click());
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toContain("/api/evaluations/EVAL-stop/stop");
  expect([...document.querySelectorAll<HTMLButtonElement>("button")].find(button=>button.textContent==="正在停止…")!.disabled).toBe(true);
  await act(async () => resolve(new Response(JSON.stringify({ status: "partial", result: { stop_request: { reason: "用户停止运行" } }, cases: Array(37).fill({}), dataset_snapshot_json: JSON.stringify({ question_ids: Array(50).fill("q") }) }), { status: 200 })));
  expect(document.body.textContent).toContain("已停止");
  expect(document.body.textContent).toContain("37 / 50");
  expect(document.querySelector(".operation-stop-button")).toBeNull();
  await act(async () => root.unmount());
});

it("restores a cycle after refresh and keeps a stop button available inside a drawer", async () => {
  vi.useFakeTimers();
  const cycle={status:'running',used:4,remaining:8};
  vi.stubGlobal('fetch',vi.fn(async (url:string)=>new Response(JSON.stringify(url.includes('/optimization') || url.includes('/experiments/') ? {id:'EXP',result:{optimization_cycle:cycle},evaluation_budget:{used:4,max:12}} : []))));
  function Harness(){const [open,setOpen]=useState(true);return <DrawerShell open={open} onOpenChange={setOpen} title="运行详情"><p>后台任务</p></DrawerShell>;}
  const root=createRoot(document.body.appendChild(document.createElement('div')));
  try {
    await act(async()=>root.render(<OperationProvider><Harness/></OperationProvider>));
    const dialog=document.querySelector('[role="dialog"]')!;
    expect([...dialog.querySelectorAll(".ui-run-actions button")].find(button=>button.textContent==="停止运行")).toBeDefined();
    expect(dialog.querySelector('.ui-run-progress')?.textContent).toContain('4 / 12');
  } finally {await act(async()=>root.unmount());vi.useRealTimers();}
});

it("keeps evaluation running when the stop request fails", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "服务不可用" }), { status: 503 })));
  function Harness() { const op = useOperation(); useEffect(() => { op.watchEvaluation("EVAL-stop", "Baseline Evaluation"); }, []); return null; }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<OperationProvider restore={false}><Harness /></OperationProvider>));
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>(".ui-run-actions button")].find(button=>button.textContent==="停止运行")!.click());
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find(button=>button.textContent==="确认停止")!.click());
  expect(document.body.textContent).toContain("停止请求失败");
  expect([...document.querySelectorAll<HTMLButtonElement>(".ui-run-actions button")].find(button=>button.textContent==="停止运行")!.disabled).toBe(false);
  expect(document.body.textContent).not.toContain("已停止");
  await act(async () => root.unmount());
});
