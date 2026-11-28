// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { RichContent } from "./components/RichContent";
import { CaseAnswer } from "./components/CaseAnswer";
import { DrawerActions, DrawerShell } from "./components/Dialog";
import { DrawerSection, StatusBadge } from "./ui/Primitives";
import { diffParams, fmtCost, fmtCount, fmtEmpty, fmtLatency, fmtPercent, fmtTokens } from "./presentation/format";
import { parameterLabel } from "./presentation/terms";
import { configChanges } from "./components/comparisonData";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
let root: Root;
function render(node: React.ReactNode) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(node));
}
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  location.hash = "";
});
const click = (node: HTMLElement) => act(() => node.click());

it("renders superscripts, subscripts and a Markdown table together", () => {
  render(<CaseAnswer text={"周期<sup>i</sup> · H<sub>2</sub>\n\n| 维护 | 周期 |\n| --- | --- |\n| **检查** | 12个月 |"} />);
  expect(document.querySelector("sup")?.textContent).toBe("i");
  expect(document.querySelector("sub")?.textContent).toBe("2");
  expect(document.querySelector("table th")?.textContent).toBe("维护");
  expect(document.querySelector("table td strong")?.textContent).toBe("检查");
});

it("renders safe HTML tables and discards active attributes and scripts", () => {
  render(<CaseAnswer text={'<table onclick="alert(1)"><tr><th>周期</th></tr><tr><td><script>alert(1)</script><b>每年</b></td></tr></table>'} />);
  expect(document.querySelector("tbody td")?.textContent).toBe("每年");
  expect(document.querySelector("script, [onclick]")).toBeNull();
});

it("keeps the flattened Golden Q15 evidence as saved and identifies the source table", () => {
  // 保存的逐题证据见 指挥/报告/107.md，第 81 行。
  const text = "维护活动=检查信息标签；定期地i=；每12个月=x；每36个月=；首次运行6,000小时ii=；每6,000小时ii=；每24,000小时ii=；每30,000小时ii=；参考文档=第117页的检查信息标签";
  render(<CaseAnswer text={text} />);
  expect(document.querySelector("table")).toBeNull();
  expect(document.querySelector(".rich-table-source")?.textContent).toBe(text);
  expect(document.body.textContent).toContain("原文为表格，可在知识库查看");
});

it("shows the original route and one close control, and restores focus after discarding", async () => {
  location.hash = "#governance";
  function Example() {
    const [open, setOpen] = useState(false);
    return <><button onClick={() => setOpen(true)}>看详情</button><DrawerShell open={open} onOpenChange={setOpen} title="题目详情" guardEdits editDirty>
      <DrawerSection title="技术记录"><input aria-label="待保存内容" /></DrawerSection>
    </DrawerShell></>;
  }
  render(<Example />);
  const trigger = document.querySelector("button")!;
  trigger.focus();
  click(trigger);
  const dialog = document.querySelector(".drawer")!;
  expect(dialog.querySelector(".drawer-head nav")?.textContent).toContain("Golden Dataset");
  expect(dialog.querySelectorAll('button[aria-label="关闭"]')).toHaveLength(1);
  expect(dialog.querySelector(".detail-footer:not(:empty)")).toBeNull();
  const escape = () => act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  escape();
  click([...document.querySelectorAll("button")].find(button => button.textContent === "取消")!);
  expect(document.querySelector(".drawer")).toBeTruthy();
  click(dialog.querySelector('button[aria-label="关闭"]')!);
  click([...document.querySelectorAll("button")].find(button => button.textContent === "确认")!);
  await act(() => new Promise(resolve => setTimeout(resolve, 0)));
  expect(document.querySelector(".drawer")).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it("uses a neutral color for an unpromoted scheme and ignores missing parameter values", () => {
  render(<StatusBadge kind="not_promoted" />);
  expect(document.querySelector(".ui-status.neutral")?.textContent).toBe("未晋升");
  expect(configChanges({ temperature: 0 }, { temperature: null })).toEqual([]);
});

it("uses the same rich rendering inside an answer with sources and keeps citations clickable", () => {
  const onOpenCitation = vi.fn();
  render(<CaseAnswer
    text={"| 周期 | 原文 |\n| --- | --- |\n| 定期<sup>i</sup> | 按手册执行 [1] |"}
    final={[{ document: "保存手册.pdf", page_start: 4, content: "原文" }]}
    onOpenCitation={onOpenCitation}
  />);
  const citation = document.querySelector<HTMLButtonElement>("table .answer-citation")!;
  click(citation);
  expect(onOpenCitation).toHaveBeenCalledWith(expect.objectContaining({document: "保存手册.pdf", page_start: 4}));
  expect(document.querySelector("table sup")?.textContent).toBe("i");
});

it("shows unresolved table syntax as text with the hint", () => {
  render(<CaseAnswer text={"| 项目 | 周期 |\n| --- | --- |\n| 无法确定行列 |"} />);
  expect(document.querySelector("table")).toBeNull();
  expect(document.querySelector(".rich-table-source")?.textContent).toContain("| 无法确定行列 |");
});

it("keeps formatting and missing-value rules in one place", () => {
  expect(fmtCount(48, 50)).toBe("48/50");
  expect(fmtCount(0)).toBe("0");
  expect(fmtPercent(0.96)).toBe("96.0%");
  expect(fmtLatency(4300)).toBe("4.3 秒");
  expect(fmtTokens(27004)).toBe("27,004");
  expect(fmtCost(0)).toBe("¥0.00");
  expect(fmtCost(0.00324)).toBe("¥0.0032");
  expect(fmtCost(0.0001)).toBe("¥0.00010");
  expect(fmtEmpty()).toBe("—");
  expect(fmtEmpty("not_applicable")).toBe("—");
  expect(fmtEmpty("not_run")).toBe("未运行");
  expect(fmtEmpty("not_recorded")).toBe("该版本未记录");
  expect(diffParams({ temperature: 0 }, { temperature: "未知" })).toEqual([]);
  expect(diffParams({ x: { a: 0, b: [false] }, rerank: false }, { x: { b: [false], a: 0 }, rerank: true }))
    .toEqual([{ key: "rerank", before: false, after: true }]);
  expect(parameterLabel("candidate_k")).toBe("Candidate K");
  expect(parameterLabel("top_k")).toBe("Top-K");
});

it("provides a fixed action slot and collapsible technical records", () => {
  render(<DrawerShell open onOpenChange={() => {}} title="详情" identity={{id: "Q01", category: "正向", status: "correct"}}>
    <DrawerSection technical><p>原始记录</p></DrawerSection>
    <DrawerActions><button>保存</button></DrawerActions>
  </DrawerShell>);
  const drawer = document.querySelector(".drawer")!;
  expect(Array.from(drawer.querySelectorAll(".drawer-identity .ui-tag")).map(tag => tag.textContent)).toEqual(["Q01", "正向", "答对"]);
  expect(drawer.querySelector(".detail-footer button")?.textContent).toBe("保存");
  expect(drawer.querySelector(".detail-content .detail-footer")).toBeNull();
  expect(drawer.querySelector("details")?.open).toBe(false);
  expect(drawer.querySelector("summary")?.textContent).toBe("展开技术记录");
});

it("keeps evidence line breaks and shows unrecoverable HTML table text safely", () => {
  const evidence = "检查电源和刷盘。\n□\n检查电源和刷盘。";
  render(<>
    <RichContent mode="evidence" text={evidence} />
    <RichContent mode="evidence" text={'<table onclick="alert(1)">正文无法归入单元格<script>alert(2)</script></table>'} />
  </>);
  expect(document.querySelector(".rich-evidence-text")?.textContent).toBe(evidence);
  expect(document.querySelector("table, script, [onclick]")).toBeNull();
  expect(document.querySelector(".rich-table-source")?.textContent).toContain("正文无法归入单元格");
  expect(document.querySelector(".rich-table-source")?.textContent).not.toContain("alert(2)");
});
