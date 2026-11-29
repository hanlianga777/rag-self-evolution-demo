// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { invalidateReads } from "./api";
import { KnowledgePage } from "./pages/KnowledgePage";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ""; invalidateReads(); vi.unstubAllGlobals(); });

const manual = "ABB_IRB1300_产品手册_3HAC070390-010_第3部分_p369-552_官方PDF_中文版.pdf";
const topics = [
  { name: "维修", size: 90, quota: 7, actual_question_count: 5,
    source_documents: [manual, "手册乙.pdf"],
    representative_children: [{ chunk_id: "C1", document: "手册甲.pdf", document_id: "D1",
      page_start: 2, content_preview: "6 | 操作=校验；注释=" + "代表片段".repeat(24) }] },
  { name: "安全", size: 10, quota: 1, source_documents: [manual] },
];

async function mount() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ topics, child_count: 200 }))));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const index = { embedding_model: "text-embedding-v4", vector_index: "FAISS IndexFlatIP", keyword_retrieval: "BM25" };
  await act(async () => root.render(<KnowledgePage data={{ documents: [], overview: { knowledge: { index } } }} />));
}

it("opens one topic table, uses the full corpus denominator and shows only supplied columns", async () => {
  await mount();
  const grid = document.querySelector(".knowledge-topic-grid")!;
  expect(grid.querySelectorAll("li")).toHaveLength(2);
  expect(grid.querySelector<HTMLElement>(".knowledge-topic-bar > i")?.style.width).toBe("45%");
  expect(document.querySelector(".business-topics")).toBeNull();
  const detail = [...document.querySelectorAll<HTMLButtonElement>(".knowledge-coverage button")]
    .filter(button => button.textContent === "查看详情");
  expect(detail).toHaveLength(1);
  expect(grid.contains(detail[0])).toBe(false);
  await act(async () => detail[0].click());
  const drawer = document.querySelector(".topic-coverage-drawer")!;
  expect(drawer.textContent).toContain("200 个 Child");
  expect(drawer.textContent).toContain("2 个业务主题");
  expect([...drawer.querySelectorAll("thead th")].map(cell => cell.textContent)).toEqual([
    "主题", "片段数", "占比", "来源文档", "正向题位", "实际出题数",
  ]);
  const sourceTags = [...drawer.querySelectorAll("tbody .ui-tag")];
  expect(sourceTags.map(tag => tag.getAttribute("title"))).toEqual([
    "IRB 1300 产品手册 第 3 部分", "手册乙", "IRB 1300 产品手册 第 3 部分",
  ]);
  expect(drawer.querySelector(".topic-representatives")).toBeNull();
  await act(async () => drawer.querySelector<HTMLTableRowElement>("tbody tr")!.click());
  const sample = drawer.querySelector(".topic-representatives")!;
  expect(sample.querySelector("p")?.textContent).toBe(("6 操作 校验 注释 " + "代表片段".repeat(24)).slice(0, 80) + "…");
  await act(async () => sample.querySelector("button")!.click());
  const citation = document.querySelector(".citation-drawer.is-stacked")!;
  expect(citation.querySelector<HTMLImageElement>("img")?.src).toContain("page=2");
  expect(citation.querySelector(".citation-quote")?.textContent).toContain("代表片段".repeat(24));
  await act(async () => citation.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!.click());
  expect(drawer.querySelector(".topic-representatives")?.textContent).toContain("手册甲");
});

it("opens from the whole topic card with its row and representatives already selected", async () => {
  await mount();
  const topic = document.querySelector<HTMLButtonElement>(".knowledge-topic-grid button")!;
  await act(async () => topic.click());
  const drawer = document.querySelector(".topic-coverage-drawer")!;
  expect(drawer.querySelector('tbody button[aria-expanded="true"]')?.textContent).toBe("维修");
  expect(drawer.querySelector(".topic-representatives")?.getAttribute("aria-label")).toBe("维修代表片段");
});

it("shows the embedding model separately from the hybrid index description", async () => {
  await mount();
  const lastValue = document.querySelector(".knowledge-summary dl > div:last-child dd")!;
  expect(lastValue.firstElementChild?.textContent).toBe("text-embedding-v4");
  expect(lastValue.lastElementChild?.textContent).toBe("FAISS + BM25 混合索引");
});
