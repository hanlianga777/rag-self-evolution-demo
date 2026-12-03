import { mergeEvaluationProgress, hasEvaluationDetails } from "./evaluationProgress";
import { Component, useCallback, useEffect, useRef, useState, type ComponentType, type ErrorInfo, type MouseEvent, type ReactNode } from "react";
import { Bot, Menu } from "lucide-react";
import { ICONS } from "./ui/icons";
import { appDataVersion, identityKey, loadAppData } from "./api";
import { onIdle, warmPageData, warmupRoute } from "./pageWarmup";
import { PageWarmupContext } from "./preload";
import { OverviewPage } from "./pages/OverviewPage";
import { PageShell, pageHeadings } from "./components/PageShell";
import { useOperation } from "./operation";
import type { AppData, Page } from "./types";

type Route = Exclude<Page, "overview">;
type RouteProps = { data: AppData; navigate?: (page: Page) => void; onChanged?: () => Promise<void> };
const pageModules = {
  evaluation: () => import("./pages/EvaluationPage").then(module => module.EvaluationPage),
  evolution: () => import("./pages/EvolutionPage").then(module => module.EvolutionPage),
  governance: () => import("./pages/GovernancePage").then(module => module.GovernancePage),
  knowledge: () => import("./pages/KnowledgePage").then(module => module.KnowledgePage),
  settings: () => import("./pages/SettingsPage").then(module => module.SettingsPage),
  verification: () => import("./pages/VerificationPage").then(module => module.VerificationPage),
  versions: () => import("./pages/VersionsPage").then(module => module.VersionsPage),
} satisfies Record<Route, () => Promise<ComponentType<RouteProps>>>;
const pageViews: Partial<Record<Route, ComponentType<RouteProps>>> = {};
const pendingViews: Partial<Record<Route, Promise<void>>> = {};

function loadPageView(page: Page) {
  if (page === "overview" || pageViews[page]) return Promise.resolve();
  return pendingViews[page] ??= pageModules[page]().then(view => { pageViews[page] = view; })
    .finally(() => { delete pendingViews[page]; });
}

const pagesInNav = Object.keys(pageHeadings) as Page[];
const pageFromHash = (): Page => pagesInNav.find(page => `#${page}` === location.hash.split("?")[0]) || "overview";

export default function App() {
  const [pages, setPages] = useState<Partial<Record<Page, AppData>>>({}); const [error, setError] = useState(""); const [page, setPage] = useState<Page>(pageFromHash);
  const [pagesWarming, setPagesWarming] = useState(true);
  const data = pages[page];
  const activePage = useRef(page); activePage.current = page;
  const [menuOpen, setMenuOpen] = useState(false);
  const requests = useRef(0); const completed = useRef(new Set<string>()); const operation = useOperation();
  const foreground = useRef<Promise<void>>(Promise.resolve());
  const refresh = useCallback(() => {
    const read = (async () => {
      const request = ++requests.current; setError("");
      try {
        const [next] = await Promise.all([loadAppData(true, page), loadPageView(page)]);
        if (request === requests.current) setPages(previous => {
          if (appDataVersion(next) && appDataVersion(next) === appDataVersion(previous[page])) return previous;
          const old = Object.values(previous)[0];
          return { ...(old && identityKey(old.workspace) !== identityKey(next.workspace) ? {} : previous), [page]: previous[page]?.evaluation?.id && previous[page]?.evaluation?.id === next.evaluation?.id && !hasEvaluationDetails(next.evaluation || {}) ? { ...next, evaluation: mergeEvaluationProgress(previous[page]!.evaluation, next.evaluation) } : next };
        });
      } catch (reason) { if (request === requests.current) setError((reason as Error).message); }
    })();
    foreground.current = read;
    return read;
  }, [page]);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => { if (!cancelled) void refresh(); });
    return () => { cancelled = true; };
  }, [page, refresh]);
  useEffect(() => { if (operation.operations.some(item => item.status !== "running" && !completed.current.has(item.id) && (completed.current.add(item.id), true))) void refresh(); }, [operation.operations, refresh]);
  useEffect(() => () => { requests.current++; }, []);
  useEffect(() => { window.addEventListener("focus", refresh); return () => window.removeEventListener("focus", refresh); }, [refresh]);
  useEffect(() => { const syncPage = () => { if (location.hash !== "#main-content") setPage(pageFromHash()); }; window.addEventListener("hashchange", syncPage); return () => window.removeEventListener("hashchange", syncPage); }, []);
  const prefetched = useRef(new Map<Page, Promise<AppData | undefined>>());
  const latestPages = useRef(pages); latestPages.current = pages;
  const prefetch = useCallback((target: Page) => {
    const module = loadPageView(target);
    void module.catch(()=>{});
    if (latestPages.current[target]) return Promise.resolve(latestPages.current[target]);
    if (!prefetched.current.has(target)) prefetched.current.set(target, loadAppData(true, target).then(async next => {
      await module;
      await warmPageData(target, next).catch(() => {});
      setPages(previous => {
        const current = Object.values(previous)[0];
        if (previous[target] || current && identityKey(current.workspace) !== identityKey(next.workspace)) return previous;
        return { ...previous, [target]: next };
      });
      return next;
    }).catch(() => undefined).finally(() => prefetched.current.delete(target)));
    return prefetched.current.get(target)!;
  }, []);
  const knownWorkspace = Object.values(pages)[0]?.workspace;
  const workspaceIdentity = knownWorkspace ? identityKey(knownWorkspace) : '';
  useEffect(() => {
    if (!workspaceIdentity) return;
    setPagesWarming(true);
    let cancelled = false;
    const cancelIdle = onIdle(async () => {
      for (const target of warmupRoute) {
        await foreground.current;
        if (cancelled) return;
        if (target === activePage.current) continue;
        await prefetch(target);
      }
      if (!cancelled) setPagesWarming(false);
    });
    return () => { cancelled = true; cancelIdle(); };
  }, [workspaceIdentity, prefetch]);
  const navigate = (next: Page) => {
    void prefetch(next);
    if (location.hash !== `#${next}`) {
      const oldURL = location.href;
      history.pushState(null, "", `#${next}`);
      // pushState updates the URL without emitting the event used by pages and tabs.
      window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: location.href }));
    }
    setMenuOpen(false);
  };
  const skeleton = <PageShell className="page page-loading" page={page}><div className="golden-skeleton" role="status" aria-label="正在加载页面内容">{[1,2,3].map(index=><span key={index} aria-hidden="true"/>)}</div></PageShell>;
  const PageView = page === "overview" ? undefined : pageViews[page];
  const content = !data ? error ? <div className="state" role="alert"><h1>无法加载当前页面</h1><p>{error}</p><button className="primary" onClick={() => void refresh()}>重试</button></div> : skeleton
    : PageView ? <PageView data={data} navigate={navigate} onChanged={refresh} />
    : page === "overview" ? <OverviewPage data={data} navigate={navigate} /> : skeleton;
  const links = pagesInNav.map(target => <NavigationLink key={target} target={target} page={page} navigate={navigate} prefetch={prefetch} />);
  return <PageWarmupContext.Provider value={pagesWarming}>
    <div className="app-shell">
      <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.getElementById("main-content")?.focus(); }}>跳转到主内容</a>
      <aside>
        <div className="brand"><Bot size={21} aria-hidden="true" /><span>RAG Evolution</span></div>
        <nav aria-label="主导航">{links}</nav>
      </aside>
      <main id="main-content" className="main" tabIndex={-1}>
        <button className="secondary mobile-menu" aria-expanded={menuOpen} aria-controls="mobile-navigation" onClick={() => setMenuOpen(!menuOpen)}><Menu size={16} aria-hidden="true" />菜单</button>
        {menuOpen && <nav id="mobile-navigation" className="mobile-navigation" aria-label="移动导航">{links}</nav>}
        {data && error && <p className="error-notice" role="alert">{error}<button onClick={() => void refresh()}>重试</button></p>}
        <PageErrorBoundary key={`${page}:${identityKey(data?.workspace)}`}>{content}</PageErrorBoundary>
      </main>
    </div>
  </PageWarmupContext.Provider>;
}

export class PageErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error(error, info.componentStack); }
  render() {
    if (this.state.error) return <div className="state" role="alert"><h1>页面加载异常</h1><p>{(this.state.error as Error).message}</p><button className="primary" onClick={() => location.reload()}>重新加载</button></div>;
    return this.props.children;
  }
}

function NavigationLink({ target, page, navigate, prefetch }: { target: Page; page: Page; navigate: (page: Page) => void; prefetch: (page: Page) => Promise<unknown> }) {
  const { icon, title } = pageHeadings[target];
  const Icon = ICONS[icon];
  const activate = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(target);
  };
  return <a href={`#${target}`} className={page === target ? "active" : undefined} aria-current={page === target ? "page" : undefined} onMouseEnter={() => void prefetch(target)} onFocus={() => void prefetch(target)} onClick={activate}>
    <Icon size={17} strokeWidth={1.75} aria-hidden="true" focusable="false" /><span title={title}>{title}</span>
  </a>;
}
