import { createContext, useEffect, useRef, type ReactNode } from "react";
import { pagePurpose } from "../helpText";
import type { Page } from "../types";
import { useSelectionIndicator } from "../ui/selectionIndicator";
import { IconTile, type IconName } from "../ui/icons";

export const PageNavigationContext = createContext("");

export const pageHeadings = {
  overview: { title: "RAG 自进化概览", icon: "overview" },
  knowledge: { title: "知识库", icon: "knowledge" },
  governance: { title: "Golden Dataset", icon: "golden" },
  settings: { title: "Pipeline 配置", icon: "pipeline" },
  evaluation: { title: "Baseline", icon: "baseline" },
  evolution: { title: "Agent 工作台", icon: "agent" },
  versions: { title: "发布", icon: "release" },
  verification: { title: "问答验证", icon: "verify" },
} satisfies Record<Page, { title: string; icon: IconName }>;

/** Shared viewport shell: headers stay visible; only the content scrolls. */
export function PageShell({ page, className = "page", actions, titleStatus, tabs, resetKey, children }: {
  page: Page; className?: string; actions?: ReactNode; titleStatus?: ReactNode; tabs?: ReactNode; resetKey?: string; children: ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  useSelectionIndicator(header, ".tabs", "button.active, button.selected", tabs);
  useEffect(() => { if (content.current) content.current.scrollTop = 0; }, [resetKey]);
  const { title, icon } = pageHeadings[page];
  return <PageNavigationContext.Provider value={`${page}:${resetKey ?? ""}`}><div className={`${className} page-shell`}>
    <header className="page-shell-header" ref={header}>
      <div className="page-title">
        <div className="page-heading">
          <h1><IconTile name={icon} /><span className="page-heading-text" title={title}>{title}</span>{titleStatus}</h1>
          <p className="ui-kicker page-purpose" title={pagePurpose[page]}>{pagePurpose[page]}</p>
        </div>
        {actions && <div className="header-actions">{actions}</div>}
      </div>
      {tabs}
    </header>
    <div ref={content} className="page-content">{children}</div>
  </div></PageNavigationContext.Provider>;
}
