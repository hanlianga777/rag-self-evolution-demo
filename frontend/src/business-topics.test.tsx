// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { KnowledgePage } from "./pages/KnowledgePage";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

const topics = [
  { name: "维修", size: 90, quota: 7, actual_question_count: 5,
    source_documents: ["手册甲.pdf", "手册乙.pdf"],
    representative_children: [{ chunk_id: "C1", document: "手册甲.pdf", document_id: "D1",
      page_start: 2, content_preview: "代表片段".repeat(24) }] },
  { name: "安全", size: 10, quota: 1 },
];

async function mount() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ topics, child_count: 200 }))));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<KnowledgePage data={{ documents: [], overview: { knowledge: {} } }} />));
}

it("opens one topic table, uses the full corpus denominator and shows only supplied columns", async () => {
  await mount();
  const grid = document.querySelector(".knowledge-topic-grid")!;
  expect(grid.querySelectorAll("li")).toHaveLength(2);
  expect(grid.querySelector<HTMLElement>(".knowledge-topic-bar > i")?.style.width).toBe("45%");
  expect(document.querySelector(".business-topics")).toBeNull();
  await act(async () => grid.querySelector("button")!.click());
  const drawer = document.querySelector(".topic-coverage-drawer")!;
  expect(drawer.textContent).toContain("200 个 Child");
  expect(drawer.textContent).toContain("2 个业务主题");
  expect([...drawer.querySelectorAll("thead th")].map(cell => cell.textContent)).toEqual([
    "主题", "片段数", "占比", "来源文档", "正向题位", "实际出题数",
  ]);
  expect(drawer.querySelector(".topic-representatives")).toBeNull();
  await act(async () => drawer.querySelector<HTMLTableRowElement>("tbody tr")!.click());
  const sample = drawer.querySelector(".topic-representatives")!;
  expect(sample.querySelector("p")?.textContent).toBe("代表片段".repeat(20) + "…");
  await act(async () => sample.querySelector("button")!.click());
  const citation = document.querySelector(".citation-drawer.is-stacked")!;
  expect(citation.querySelector<HTMLImageElement>("img")?.src).toContain("page=2");
  expect(citation.querySelector(".citation-quote")?.textContent).toContain("代表片段".repeat(24));
  await act(async () => citation.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!.click());
  expect(drawer.querySelector(".topic-representatives")?.textContent).toContain("手册甲");
});
