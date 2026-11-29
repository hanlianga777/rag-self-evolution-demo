import { FillTagRow, FullTextContext, TagRow, type StatusKind } from "../ui/Primitives";
import { statusNames } from "../presentation/terms";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useOperation } from "../operation";
import { pageHeadings, PageNavigationContext } from "./PageShell";
import type { Page } from "../types";
import { IconLabel, type IconName } from "../ui/icons";

const DrawerContext = createContext<{ title: string; footer: HTMLDivElement | null } | null>(null);

export function DrawerActions({ children }: { children: ReactNode }) {
  const drawer = useContext(DrawerContext);
  return drawer ? drawer.footer && createPortal(children, drawer.footer) : children;
}

type DrawerShellProps = {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  title: string;
  titleIcon?: IconName;
  titleTooltip?: string;
  children: ReactNode;
  origin?: string;
  identity?: { id?: string; category?: string; status?: StatusKind };
  headerTags?: string[];
  configurationTags?: string[];
  headerBadge?: ReactNode;
  actions?: ReactNode;
  className?: string;
  guardEdits?: boolean;
  editDirty?: boolean;
  contentKey?: string;
  stack?: boolean;
};

export function DrawerShell({ open, onOpenChange, title, titleIcon, titleTooltip, children, origin, identity, headerTags, configurationTags, headerBadge, actions, className = "", guardEdits = false, editDirty, contentKey, stack = false }: DrawerShellProps) {
  const parent = useContext(DrawerContext);
  const stacked = stack && !!parent;
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const route = typeof location === "undefined" ? "" : location.hash.slice(1).split("?")[0];
  const backLabel = origin || parent?.title || (Object.hasOwn(pageHeadings, route) ? pageHeadings[route as Page].title : "原页");
  const identityParts = [identity?.id, identity?.category, identity?.status && statusNames[identity.status]].filter((value): value is string => !!value);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [dirty, setDirty] = useState(false), [discard, setDiscard] = useState(false);
  const navigation = useContext(PageNavigationContext);
  const previousNavigation = useRef(navigation);
  const closeOnNavigation = useRef(onOpenChange);
  closeOnNavigation.current = onOpenChange;
  useEffect(() => {
    const changed = previousNavigation.current !== navigation;
    previousNavigation.current = navigation;
    if (open && changed) closeOnNavigation.current(false);
  }, [navigation, open]);
  useEffect(() => {
    if (!open) return;
    const initialHash = location.hash;
    const close = () => {
      if (location.hash !== initialHash && location.hash !== "#main-content") closeOnNavigation.current(false);
    };
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, [open]);
  useEffect(() => { setDirty(false); setDiscard(false); }, [open, contentKey]);
  useEffect(() => { if (editDirty === false) setDiscard(false); }, [editDirty]);
  const changeOpen = (value: boolean) => { if (!value && guardEdits && (editDirty ?? dirty)) setDiscard(true); else { setDirty(false); setDiscard(false); onOpenChange(value); } };
  const contentRef = useRef<HTMLDivElement | null>(null);
  const { registerDialogHost, unregisterDialogHost } = useOperation();
  const setContentRef = useCallback((node: HTMLDivElement | null) => {
    if (contentRef.current) unregisterDialogHost(contentRef.current);
    contentRef.current = node;
    if (node && open) registerDialogHost(node);
  }, [open, registerDialogHost, unregisterDialogHost]);
  return <>
    <ConfirmDialog danger open={discard} onOpenChange={setDiscard} title="放弃本次修改？"
      onConfirm={() => { setDirty(false); setDiscard(false); onOpenChange(false); }}>
      <p>关闭后会丢弃本次输入，已保存的修订草案和审计记录会保留。</p>
    </ConfirmDialog>
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className={`overlay drawer-overlay${stacked ? " is-stacked" : ""}`} />
        <Dialog.Content className={`drawer ${className}${stacked ? " is-stacked" : ""}`} ref={setContentRef}
          onOpenAutoFocus={() => { previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
          onCloseAutoFocus={event => { event.preventDefault(); if (previousFocus.current?.isConnected) previousFocus.current.focus({ preventScroll: true }); }}
          onEscapeKeyDown={event => {
            const menu = Array.from(contentRef.current?.querySelectorAll<HTMLElement>("[popover]") || [])
              .find(node => typeof node.hidePopover === "function" && node.matches(":popover-open"));
            if (menu) { event.preventDefault(); menu.hidePopover(); }
          }}
          onChangeCapture={() => { if (guardEdits && editDirty === undefined) setDirty(true); }}>
          <header className="drawer-head">
            <div className="drawer-heading">
              {!headerTags && !configurationTags && <nav aria-label="详情路径">
                <button type="button" className="text-button drawer-back" onClick={() => changeOpen(false)}>
                  <ChevronLeft size={14} aria-hidden="true" />{backLabel}
                </button>
              </nav>}
              <Dialog.Title title={titleTooltip || title}>{titleIcon ? <IconLabel name={titleIcon}>{title}</IconLabel> : title}</Dialog.Title>
              <Dialog.Description className="sr-only">详情内容，可按 Esc 关闭。</Dialog.Description>
              {identityParts.length > 0 && <TagRow className="drawer-identity" tags={identityParts} />}
              {headerTags && <TagRow className="drawer-identity" tags={headerTags} />}
              {!!configurationTags?.length && <FillTagRow className="drawer-identity" tags={configurationTags} />}
            </div>
            {headerBadge}
            <Dialog.Close className="icon-button" aria-label="关闭"><X size={18} /></Dialog.Close>
          </header>
          <DrawerContext.Provider value={{ title, footer }}>
            <div className="detail-content"><FullTextContext.Provider value={true}>{children}</FullTextContext.Provider></div>
          </DrawerContext.Provider>
          <div className="detail-footer" ref={setFooter}>{actions}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </>;
}

export function ConfirmDialog({ open, onOpenChange, title, children, busy, onConfirm, confirmLabel = "确认", disabled = false, danger = false }: { open: boolean; onOpenChange: (value: boolean) => void; title: string; children: ReactNode; busy?: boolean; onConfirm: () => void; confirmLabel?: string; disabled?: boolean; danger?: boolean }) {
  const previousFocus = useRef<HTMLElement | null>(null);
  return <Dialog.Root open={open} onOpenChange={value => { if (!busy) onOpenChange(value); }}><Dialog.Portal><Dialog.Overlay className="overlay" /><Dialog.Content className="confirm-dialog" onOpenAutoFocus={() => { previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }} onCloseAutoFocus={event => { event.preventDefault(); if (previousFocus.current?.isConnected) previousFocus.current.focus({ preventScroll: true }); }}><Dialog.Title>{title}</Dialog.Title><Dialog.Description asChild><div>{children}</div></Dialog.Description><div className="header-actions"><Dialog.Close className="secondary" disabled={busy}>取消</Dialog.Close><button className={`primary${danger ? " ui-btn-danger" : ""}`} disabled={busy || disabled} onClick={onConfirm}>{busy ? "处理中…" : confirmLabel}</button></div></Dialog.Content></Dialog.Portal></Dialog.Root>;
}
