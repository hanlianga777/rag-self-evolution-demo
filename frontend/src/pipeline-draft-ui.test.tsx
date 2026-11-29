// @vitest-environment jsdom
import { goldenFixture } from "./golden-test-fixture";
import { invalidateGolden } from "./goldenCache";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { SettingsPage } from "./pages/SettingsPage";
import { GovernancePage } from "./pages/GovernancePage";
let root: ReturnType<typeof createRoot>;
afterEach(async () => { if (root) await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });
it("saves and reloads an isolated Config Draft, removes inactive Alpha and discards without changing baseline", async () => {
  const config = { query_rewrite: false, hybrid_search: true, hybrid_alpha: 0.5 };
  const pipeline = { config, baseline_config: null, draft_identity: { current_baseline_id: null }, config_draft: null as any, search_space: { query_rewrite: { allowed: [true, false] }, hybrid_search: { allowed: [true, false] }, hybrid_alpha: { allowed: [0.3, 0.5, 0.7] } } };
  const posts: any[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") { const body = JSON.parse(init.body as string); posts.push(body); pipeline.config_draft = body.config ? { config: body.config } : null; return new Response(JSON.stringify({ config_draft: pipeline.config_draft })); }
    return new Response(JSON.stringify(pipeline));
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<SettingsPage data={{}} />));
  await act(async () => document.querySelector<HTMLButtonElement>('[data-parameter="query_rewrite"] button[aria-checked="false"]')!.click());
  const rewrite = document.querySelector('[data-parameter="query_rewrite"] [role="radiogroup"]')!;
  expect(rewrite.hasAttribute("data-draft")).toBe(true);
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[data-parameter="hybrid_search"] button')].find(button => button.textContent === "关闭")!.click());
  expect([...document.querySelectorAll<HTMLButtonElement>('[data-parameter="hybrid_alpha"] button')].every(button => button.disabled)).toBe(true);
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "保存草稿")!.click());
  expect(posts[0]).toEqual({ identity: pipeline.draft_identity, config: { query_rewrite: true, hybrid_search: false } });
  expect(pipeline.config).toEqual(config);
  expect(document.body.textContent).toContain("配置草稿已保存");
  expect(rewrite.hasAttribute("data-draft")).toBe(false);
  await act(async () => root.unmount()); root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<SettingsPage data={{}} />));
  expect(document.querySelector('[data-parameter="query_rewrite"] button[aria-checked="true"]')?.textContent).toBe("开启");
  expect(document.querySelector('[data-parameter="query_rewrite"] [role="radiogroup"]')?.hasAttribute("data-draft")).toBe(false);
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "放弃修改")!.click());
  expect(posts[1].config).toBeNull();
  expect(pipeline.baseline_config).toBeNull();
});
it("keeps inactive Alpha out of a draft started from an online config without Hybrid Search", async () => {
  const online = { query_rewrite: false, hybrid_search: false };
  const baseline = { ...online, hybrid_search: true, hybrid_alpha: 0.5 };
  const pipeline = {
    active_version: { config: online }, baseline_config: baseline, baseline_defaults: baseline,
    search_space: { query_rewrite: { allowed: [true, false] }, hybrid_search: { allowed: [true, false] }, hybrid_alpha: { allowed: [0.5] } },
  };
  const posts: any[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") posts.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify(pipeline));
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<SettingsPage data={{}} />));
  await act(async () => document.querySelector<HTMLButtonElement>('[data-parameter="query_rewrite"] button[aria-checked="false"]')!.click());
  await act(async () => [...document.querySelectorAll("button")].find(button => button.textContent === "保存草稿")!.click());
  expect(posts[0].config).toEqual({ ...online, query_rewrite: true });
});
it("keeps the anomaly filter and removes the bulk rerun entry", async () => {
  const base = { stage: "candidate", review_status: "human_review_pending", probe_status: "probe_passed", qc_status: "qc_passed", test_category: "positive", evidence: [] };
  const rows = [{ ...base, id: "pass", question: "Passed" }, { ...base, id: "fail", question: "Failed", qc_status: "qc_failed" }];
  const run = { id: "G1", status: "completed", profile: { expected_count: 2 }, question_ids: rows.map(row => row.id), artifacts: {} };
  const posts: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => { if (init?.method === "POST") posts.push(url); return new Response(JSON.stringify((url.includes("/candidates?") || /\/questions\/[^/]+$/.test(url)) ? goldenFixture(url, rows) : url.endsWith('/G1') ? run : [])); }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<GovernancePage data={{ dataset: rows, generationRuns: [run] }} />));
  expect([...document.querySelectorAll<HTMLButtonElement>("button")].some(button => button.textContent === "批量重跑异常项")).toBe(false);
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>(".review-filters button")].find(button => button.textContent === "需要人工关注 1")!.click());
  expect(document.querySelector(".review-table tbody")?.textContent).toContain("Failed");
  expect(document.querySelector(".review-table tbody")?.textContent).not.toContain("Passed");
  expect(posts).toHaveLength(0);
});
