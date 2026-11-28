// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { OverviewPage } from "./pages/OverviewPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });

it("renders business and technical cards from the page's saved data with no new requests", async () => {
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const snapshot = { question_ids: ["Q01", "Q02"], questions: [{ id: "Q01", test_category: "positive" }, { id: "Q02", test_category: "ablation" }] };
  const data = {
    workspace: { current_golden_id: "golden" },
    snapshots: [{ id: "golden", status: "approved", snapshot }],
    overview: { knowledge: { target_config: { parser: "MinerU", parser_mode: "vlm", dimension: 768, embedding_model: "text-embedding-v2", rerank_model: "qwen3-rerank" }, index: { vector_index: "FAISS IndexFlatIP" } },
      production: { snapshot: { generation_model: "deepseek-flash" } },
      dataset: { positive: 20, ablation: 10, negative: 20 },
    },
    evaluation: { id: "base", status: "completed", judge: { model: "deepseek-pro" }, result: { gates: { total: 9 } } },
  };
  await act(async () => root.render(<OverviewPage data={data} navigate={() => {}} />));
  expect(document.querySelector(".page-content")?.firstElementChild?.classList.contains("ui-ov")).toBe(true);
  await act(async () => [...document.querySelectorAll("button")].find(button => button.textContent === "业务架构")!.click());
  const business = document.querySelector('[aria-label="五段闭环"]');
  expect([...business!.querySelectorAll("h3")].map(node => node.textContent))
    .toEqual(["知识准备", "考卷生产", "评测诊断", "Agent 优化", "发布与监控"]);
  expect(business?.querySelectorAll("li.approval")).toHaveLength(2);
  expect(business?.querySelector("li.auto")?.querySelector("h3")?.textContent).toBe("Agent 优化");
  expect(business?.textContent).toContain("9 项 Hard Gate");
  expect([...document.querySelectorAll('.ui-ova-question-type b')].map(node => node.textContent)).toEqual(["1", "1", "0"]);
  expect(document.querySelectorAll('[aria-label="Bad Case 的四层归因"] h3')).toHaveLength(4);
  await act(async () => [...document.querySelectorAll("button")].find(button => button.textContent === "技术架构")!.click());
  const tech = document.querySelector('[aria-label="在线问答链路"]');
  expect(tech?.querySelectorAll("h3")).toHaveLength(4);
  expect([...tech!.querySelectorAll(".ui-tag")].map(node => node.textContent)).toEqual([
    "Query Rewrite", "Multi-Query", "HyDE", "Query Decompose", "Candidate K", "Hybrid Search", "Hybrid Alpha",
    "Rerank", "Top-K", "Min Score", "Max Context Tokens", "Prompt Strategy", "Thinking", "Temperature",
  ]);
  const models = document.querySelector('[aria-label="模型与存储"]');
  expect([...models!.querySelectorAll("b")].map(node => node.textContent))
    .toEqual(["MinerU vlm", "text-embedding-v2", "qwen3-rerank", "deepseek-flash", "deepseek-pro", "FAISS", "BM25", "SQLite"]);
  expect(models?.textContent).toContain("768 维");
  expect(fetch).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});
