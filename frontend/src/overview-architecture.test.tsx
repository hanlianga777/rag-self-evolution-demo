// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { OverviewPage } from "./pages/OverviewPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("shows one selectable SVG per architecture tab without requesting additional data", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const clickTab = async (label: string) => {
    const button = [...container.querySelectorAll("button")].find(button => button.textContent === label)!;
    await act(async () => button.click());
  };
  try {
    await act(async () => root.render(<OverviewPage data={{}} navigate={() => {}} />));
    const content = container.querySelector(".page-content")!;
    expect(content.firstElementChild?.classList.contains("ui-ov")).toBe(true);

    await clickTab("业务架构");
    expect(content.children).toHaveLength(1);
    const business = content.querySelector("svg[role=img]");
    expect(business?.querySelector("title")?.textContent).toBe("RAG 自进化业务架构");
    const businessText = [...business!.querySelectorAll("text")].map(node => node.textContent);
    expect(businessText.filter(text => /^Gate [123]$/.test(text ?? ""))).toEqual(["Gate 1", "Gate 2", "Gate 3"]);
    expect(businessText).toContain("发布与监控");

    await clickTab("技术架构");
    expect(content.children).toHaveLength(1);
    expect(content.querySelectorAll("svg[role=img]")).toHaveLength(1);
    const tech = content.querySelector("svg[role=img]")!;
    expect(tech.querySelector("title")?.textContent).toBe("RAG 自进化技术架构");
    const techText = [...tech.querySelectorAll("text")].map(node => node.textContent);
    expect(techText).toContain("Agent 可调参数（13 项）");
    expect(techText).toContain("上下文组装");
    expect(content.textContent).not.toContain("技术详情");
    expect(content.querySelector("details")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();

    await clickTab("优化成果");
    expect(content.firstElementChild?.classList.contains("ui-ov")).toBe(true);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
