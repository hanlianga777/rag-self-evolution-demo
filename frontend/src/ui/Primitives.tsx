import { Children, createContext, useContext, useEffect, useLayoutEffect, useId, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { ClampText } from "./ClampText";
import { displayText } from "../display";
import { HoverCard } from "./HoverCard";
import { statusNames, type StatusKind } from "../presentation/terms";
import { Icon, IconLabel, cardIcon } from "./icons";
import { CountUp } from "./CountUp";
export type { StatusKind } from "../presentation/terms";

export function Tag({ text }: { text: string }) {
  return <span className="ui-tag" title={text}><span>{text}</span></span>;
}

export function TagRow({ tags, className = "", fill = false }: { tags: string[]; className?: string; fill?: boolean }) {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return;
    const fit = () => {
      if (!element.clientWidth) return;
      const gap = Number.parseFloat(getComputedStyle(element).columnGap) || 0;
      const even = fill && tags.length >= 2 && tags.length <= 4;
      const labels = Array.from(element.querySelectorAll<HTMLElement>(".ui-tag"));
      const widthOf = (child: HTMLElement) => {
        const style = getComputedStyle(child);
        const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
        const text = child.firstElementChild!;
        const full = text.getBoundingClientRect().width + padding;
        const sixth = Array.from((text.textContent || "").matchAll(/\S/gu))[5];
        if (!sixth || !text.firstChild) return { full, minimum: full };
        const prefix = document.createRange();
        prefix.setStart(text.firstChild, 0);
        prefix.setEnd(text.firstChild, sixth.index + sixth[0].length);
        const canvas = document.createElement("canvas").getContext("2d");
        if (canvas) canvas.font = style.font;
        const ellipsis = canvas?.measureText("…").width ?? parseFloat(style.fontSize);
        return { full, minimum: Math.min(full, prefix.getBoundingClientRect().width + padding + ellipsis) };
      };
      for (const child of labels) {
        child.removeAttribute("data-overflow");
        child.removeAttribute("data-last");
      }
      const widths = labels.map(widthOf);
      let remaining = element.clientWidth;
      let clipped = false;
      if (even) {
        const ranked = labels.map((child, index) => ({ child, ...widths[index] })).sort((a, b) => b.minimum - a.minimum);
        while (ranked.length && ranked[0].minimum > (remaining - gap * (ranked.length - 1)) / ranked.length) {
          ranked.shift()!.child.setAttribute("data-overflow", "");
        }
        return;
      }
      for (const [index, child] of labels.entries()) {
        const { full, minimum } = widths[index];
        if (clipped || full > remaining) {
          child.setAttribute(!clipped && minimum <= remaining ? "data-last" : "data-overflow", "");
          clipped = true;
        }
        remaining -= full + gap;
      }
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [tags, fill]);
  return <div ref={row} className={`ui-tag-row${fill && tags.length >= 2 && tags.length <= 4 ? " ui-tag-fill" : ""} ${className}`.trim()} title={tags.join(" · ")}>
    {tags.map((text, index) => <Tag key={index} text={text} />)}
  </div>;
}

export function FillTagRow({ tags, className }: { tags: string[]; className?: string }) {
  return <TagRow tags={tags} className={className} fill />;
}

export function Card({ variant = "normal", className = "", children, ...props }: ComponentProps<"section"> & {
  variant?: "normal" | "focus" | "secondary";
}) {
  return <section {...props} className={`ui-card ui-card-${variant}${props.onClick ? " ui-card-clickable" : ""} ${className}`.trim()}>{children}</section>;
}

const resultIcons = {
  correct: { icon: "correct", label: "答对" },
  incorrect: { icon: "incorrect", label: "答错" },
  unchanged: { icon: "unchanged", label: "无变化" },
} as const;

export function ResultIcon({ result, decorative = false }: { result: keyof typeof resultIcons; decorative?: boolean }) {
  const { icon, label } = resultIcons[result];
  return <Icon name={icon} label={decorative ? undefined : label} className={`ui-result-icon ${result}`} />;
}

/* ------------------------------------------------------------------
 * StatTransition：前后对比数值，例如 44 → 48、42.2 → 36.7 秒
 * ------------------------------------------------------------------ */
export type Direction = "higher" | "lower";

export function StatTransition({ from, to, unit, better = "higher", digits, animate = false, delta = false, deltaUnit, className = "" }: {
  from: number | null | undefined; to: number | null | undefined; unit?: string; better?: Direction; digits?: number; animate?: boolean; delta?: boolean; deltaUnit?: string; className?: string;
}) {
  const usable = (value: number | null | undefined): value is number => typeof value === "number" && Number.isFinite(value);
  const fmt = (value: number) => digits == null ? String(value) : value.toFixed(digits);
  const display = (value: number) => animate && digits == null ? <CountUp value={value} /> : fmt(value);
  const known = usable(from) && usable(to);
  const diff = known ? to - from : 0;
  const improved = known && diff !== 0 && (better === "higher" ? diff > 0 : diff < 0);
  const worse = known && diff !== 0 && !improved;
  return <span className={`ui-transition ${className}`.trim()}>
    {usable(from) && <span className="from">{display(from)}</span>}
    {usable(from) && !usable(to) && unit && <span className="unit">{unit}</span>}
    {known && <span className="arrow" aria-hidden="true">→</span>}
    {usable(to) ? <span className={`to${improved ? " better" : ""}`}>{display(to)}{unit && <span className="unit">{unit}</span>}</span> :
      <span className="transition-missing" aria-label="未记录">—</span>}
    {delta && known && <DeltaChip value={diff} digits={digits} unit={deltaUnit ?? unit} tone={improved ? "good" : worse ? "bad" : "flat"} />}
  </span>;
}

export function DeltaChip({ value, digits, unit = "", tone }: { value: number; digits?: number; unit?: string; tone: "good" | "bad" | "flat" }) {
  const abs = digits == null ? Math.abs(value) : Math.abs(value).toFixed(digits);
  const sign = value > 0 ? "+" : value < 0 ? "−" : "±";
  return <span className={`ui-delta ${tone}`}>{sign}{abs}{unit ? ` ${unit}` : ""}</span>;
}

const statusTones: Record<StatusKind, string> = {
  correct: "good", incorrect: "bad", qualified: "good", not_qualified: "bad",
  not_run: "neutral", running: "navy live", completed: "neutral", paused: "neutral",
  execution_failed: "bad", skipped: "neutral", recommended: "navy", recommended_pending_approval: "navy",
  not_promoted: "neutral", pending_release: "navy", approved_pending_release: "navy", released: "good",
};

export function StatusBadge({ kind }: { kind: StatusKind }) {
  const tone = statusTones[kind];
  const verdict = tone === "good" || tone === "bad";
  const icon = kind === "running" ? "status" : kind === "paused" ? "pause" : kind.startsWith("recommended") ? "recommend"
    : kind.includes("release") ? "release" : kind === "completed" ? "report" : "time";
  return <span className={`ui-status ${tone} has-icon${verdict ? " has-result" : ""}`} title={statusNames[kind]}>
    {verdict ? <ResultIcon result={tone === "good" ? "correct" : "incorrect"} decorative /> : <Icon name={icon} />}
    {statusNames[kind]}
  </span>;
}

/* ------------------------------------------------------------------
 * QuestionBadge：Q04 题号徽章（修好 / 弄坏 / 仍未修好 / 无变化），悬停看题目
 * ------------------------------------------------------------------ */
export type QuestionTone = "fixed" | "broken" | "open" | "neutral";
const TONE_TEXT: Record<QuestionTone, string> = { fixed: "修好", broken: "新增 Bad Case", open: "仍未修好", neutral: "无变化" };

export function QuestionBadge({ id, tone = "neutral", question, detail }: { id: string; tone?: QuestionTone; question?: string; detail?: ReactNode }) {
  const badge = <span className={`ui-q is-${tone}`} tabIndex={question || detail ? 0 : undefined} aria-label={`${id} ${TONE_TEXT[tone]}`}>{id}</span>;
  if (!question && !detail) return badge;
  return <HoverCard content={<div style={{ maxWidth: 360 }}>
    <div><b>{id}</b> · {TONE_TEXT[tone]}</div>
    {question && <div style={{ marginTop: 4 }}>{question}</div>}
    {detail && <div style={{ marginTop: 6, color: "var(--ui-hover-detail-ink)" }}>{detail}</div>}
  </div>}>{badge}</HoverCard>;
}

export function QuestionList({ items }: { items: { id: string; tone?: QuestionTone; question?: string; detail?: ReactNode }[] }) {
  if (!items.length) return <span className="ui-q neutral" aria-label="无">无</span>;
  return <span className="ui-q-list">{items.map(item => <QuestionBadge key={item.id} {...item} />)}</span>;
}

/* ------------------------------------------------------------------
 * ParamChip：参数变化胶囊，例如 Candidate K 12 → 24
 * ------------------------------------------------------------------ */
export function ParamChip({ label, from, to, keyParam = false, keyLabel = "本题关键" }: { label: string; from?: ReactNode; to: ReactNode; keyParam?: boolean; keyLabel?: string }) {
  return <span className={`ui-param${keyParam ? " key" : ""}`}>
    {label} <b>{from != null ? <>{from} → {to}</> : to}</b>
    {keyParam && <small>{keyLabel}</small>}
  </span>;
}

export function Metric({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return <div className="metric"><span><IconLabel name={cardIcon(label)}>{label}</IconLabel></span><strong>{value}</strong>{note && <small>{note}</small>}</div>;
}

export function LoadingSkeleton({ label }: { label: string }) {
  return <div className="loading-skeleton" role="status" aria-label={label}><span /><span /><span /></div>;
}

export function Section({ title, action, children }: { title: ReactNode; action?: ReactNode; children: ReactNode }) {
  const inDrawer = useContext(FullTextContext);
  return <section className={`panel${inDrawer ? " drawer-section" : ""}`}><div className="section-head"><h2 title={typeof title === "string" ? title : undefined}>{typeof title === "string" ? <IconLabel name={cardIcon(title)}>{title}</IconLabel> : title}</h2>{action}</div>{children}</section>;
}

export function Status({ value }: { value: string }) {
  const normalized = value.toLowerCase().replaceAll(" ", "_");
  const kind = normalized !== "running" && Object.hasOwn(statusNames, normalized) ? normalized as StatusKind : undefined;
  return kind ? <StatusBadge kind={kind} /> : <span>{displayText(value)}</span>;
}

export function TableVerdict({ value, pass = statusNames.correct, fail = statusNames.incorrect }: { value: boolean | null | undefined; pass?: string; fail?: string }) {
  return typeof value === "boolean" ? <span className={`ui-verdict ${value ? "ok" : "bad"}`}><ResultIcon result={value ? "correct" : "incorrect"} decorative />{value ? pass : fail}</span> : <span className="muted">未判定</span>;
}

export const FullTextContext = createContext(false);

export function TruncatedText({ children, lines = 2, hoverOnly = false }: { children: ReactNode; lines?: 1 | 2 | 3 | 4; hoverOnly?: boolean }) {
  const parts = Children.toArray(children);
  const plain = parts.every(part => typeof part === "string" || typeof part === "number");
  return <div className="clamp-text-host" onClick={event => { if (!hoverOnly && (event.target as Element).closest('.ui-clamp[data-truncated="true"]')) event.stopPropagation(); }}><ClampText text={plain ? parts.join("") : ""} lines={lines} hoverOnly={hoverOnly} className={plain && !hoverOnly ? "" : `truncated-text line-clamp-${lines}`}>{plain ? undefined : children}</ClampText></div>;
}

export function FixedTableCard({ children }: { children: ReactNode }) { return <div className="table-scroll fixed-table">{children}</div>; }

export function Disclosure({ label, children }: { label: string; children: ReactNode }) { return <section className="disclosure"><h3 className="disclosure-heading">{label}</h3>{children}</section>; }

export type SelectOption = { value: string; label: string; description?: string; title?: string };

export function CustomSelect({ ariaLabel, value, options, onChange, disabled = false, placeholder }: { ariaLabel: string; value: string; options: SelectOption[]; onChange: (value: string) => void; disabled?: boolean; placeholder?: string }) {
  const id = useId();
  const host = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(Math.max(0, options.findIndex(option => option.value === value)));
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!host.current?.contains(event.target as Node)) setOpen(false); };
    const close = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    const another = (event: Event) => { if ((event as CustomEvent).detail !== id) setOpen(false); };
    document.dispatchEvent(new CustomEvent("custom-select-open", { detail: id }));
    document.addEventListener("custom-select-open", another);
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", close); document.removeEventListener("custom-select-open", another); };
  }, [open, id]);
  useLayoutEffect(()=>{
    const popup=list.current, button=trigger.current;
    if(!open || !popup || !button)return;
    popup.showPopover?.();
    const box=button.getBoundingClientRect(), below=innerHeight-box.bottom-8, above=box.top-8;
    const upward=below<Math.min(280,popup.scrollHeight) && above>below;
    popup.style.width=`${Math.min(Math.max(box.width,180),innerWidth-16)}px`;
    popup.style.maxHeight=`${Math.min(280,Math.max(40,upward?above:below))}px`;
    popup.style.left=`${Math.max(8,Math.min(box.left,innerWidth-popup.offsetWidth-8))}px`;
    popup.style.top=`${upward?Math.max(8,box.top-popup.offsetHeight-4):box.bottom+4}px`;
    const close=(event:Event)=>{if(!popup.contains(event.target as Node))setOpen(false);};
    document.addEventListener("scroll",close,true);window.addEventListener("resize",close);
    return ()=>{document.removeEventListener("scroll",close,true);window.removeEventListener("resize",close);};
  },[open]);
  const selected = options.find(option => option.value === value);
  const move = (index: number) => setActive(Math.max(0, Math.min(options.length - 1, index)));
  const choose = (option: SelectOption) => { setOpen(false); trigger.current?.focus(); onChange(option.value); };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) { const selectedIndex = options.findIndex(option => option.value === value); setActive(Math.max(0, Math.min(options.length - 1, selectedIndex + (event.key === "ArrowDown" ? 1 : -1)))); setOpen(true); }
      else move(active + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Home" && open) { event.preventDefault(); move(0); }
    else if (event.key === "End" && open) { event.preventDefault(); move(options.length - 1); }
    else if ((event.key === "Enter" || event.key === " ") && open) { event.preventDefault(); if (options[active]) choose(options[active]); }
    else if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); }
  };
  return <div ref={host} className={`custom-select${open ? " open" : ""}`} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}>
    <button ref={trigger} type="button" role="combobox" aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-listbox`} aria-activedescendant={open ? `${id}-option-${active}` : undefined} disabled={disabled} className="custom-select-trigger" onClick={() => { setActive(Math.max(0, options.findIndex(option => option.value === value))); setOpen(current => !current); }} onKeyDown={onKeyDown}>
      <ClampText text={selected?.label || placeholder || "请选择"} lines={1} hoverOnly /><ChevronDown size={15} aria-hidden="true" />
    </button>
    {open && <div ref={list} {...{popover:"manual"}} role="listbox" id={`${id}-listbox`} aria-label={ariaLabel} className="custom-select-listbox">{options.map((option, index) => <div id={`${id}-option-${index}`} key={option.value} role="option" aria-selected={option.value === value} data-value={option.value} className={index === active ? "active" : ""} onMouseEnter={() => move(index)} onMouseDown={event => event.preventDefault()} onClick={event => { event.preventDefault(); event.stopPropagation(); choose(option); }}><ClampText text={option.label} lines={2} hoverOnly />{option.description && <small>{option.description}</small>}</div>)}</div>}
  </div>;
}

export type Stage = { label: string; state: "completed" | "current" | "pending" | "blocked"; detail?: string; href?: string; onSelect?: () => void };

export function StageStepper({ ariaLabel, steps, compact = false }: { ariaLabel: string; steps: Stage[]; compact?: boolean }) {
  return <ol className={`stage-stepper${compact ? " compact" : ""}`} aria-label={ariaLabel}>{steps.map(step => <li key={step.label} className={step.state} aria-current={step.state === "current" ? "step" : undefined}>
    {step.onSelect ? <button type="button" onClick={step.onSelect}><strong>{step.label}</strong>{step.detail && <span>{step.detail}</span>}</button> : step.href ? <a href={step.href}><strong>{step.label}</strong>{step.detail && <span>{step.detail}</span>}</a> : <div><strong>{step.label}</strong>{step.detail && <span>{step.detail}</span>}</div>}
    <small>{step.state === "completed" ? "✓ 已完成" : step.state === "current" ? "当前阶段" : step.state === "blocked" ? "待处理" : "待开始"}</small>
  </li>)}</ol>;
}

export function ConclusionCard({ title, children, status, tone = "good" }: { title: string; children?: ReactNode; status?: ReactNode; tone?: "good" | "warning" | "bad" | "neutral" }) {
  return <section className={`conclusion-card ${tone}`}><div><h2>{title}</h2>{children && <p>{children}</p>}</div>{status}</section>;
}

export function ShortId({ value }: { value?: string | null }) {
  if (!value) return <span className="muted">未记录</span>;
  return <button type="button" className="short-id" aria-label={`复制 ID ${value}`} onClick={() => void navigator.clipboard?.writeText(value)}><ClampText text={value} lines={1} hoverOnly /></button>;
}

export function ActionMenu({ label, children, triggerText = "⋯" }: { label:string; children:ReactNode; triggerText?: string }) {
  const id=useId(), trigger=useRef<HTMLButtonElement>(null), menu=useRef<HTMLDivElement>(null), [open,setOpen]=useState(false);
  useEffect(()=>{
    const node=menu.current;
    const position=()=>{
      const button=trigger.current;
      if (!node || !button) return;
      const visible=node.matches(":popover-open"); setOpen(visible);
      if (!visible) return;
      const box=button.getBoundingClientRect();
      node.style.left=`${Math.max(8,Math.min(box.right-node.offsetWidth,innerWidth-node.offsetWidth-8))}px`;
      node.style.top=`${Math.max(8,Math.min(box.bottom+4,innerHeight-node.offsetHeight-8))}px`;
    };
    node?.addEventListener("toggle",position);
    return ()=>node?.removeEventListener("toggle",position);
  },[]);
  return <><button ref={trigger} type="button" className="secondary" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={id} {...{popovertarget:id}}>{triggerText}</button><div ref={menu} id={id} {...{popover:"auto"}} role="menu" aria-label={label} className="action-menu-content" onClick={event=>{if ((event.target as HTMLElement).closest("button,a")) menu.current?.hidePopover?.();}}>{children}</div></>;
}

/** One track style for both completion and proportions; thresholds are optional. */
export function ProgressBar({ value, max = 100, label, failed = false, threshold }: { value: number; max?: number; label: string; failed?: boolean; threshold?: number }) {
  const percent = max > 0 ? Math.max(0, Math.min(100, value / max * 100)) : 0;
  return <div className={`progress-track${failed ? " failed" : ""}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}><span style={{ width: `${percent}%` }} />{threshold != null && max > 0 && <i className="progress-threshold" style={{ left: `${Math.max(0, Math.min(100, threshold / max * 100))}%` }} aria-label={`Hard Gate ${threshold}`} />}</div>;
}

export function DrawerSection({ title, children, technical = false }: { title?: string; children: ReactNode; technical?: boolean }) {
  return technical
    ? <details className="drawer-section drawer-section-technical"><summary>{title || "展开技术记录"}</summary>{children}</details>
    : <section className="drawer-section"><h3>{title}</h3>{children}</section>;
}

export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <div className="empty-state"><p>{title}</p><p className="muted">{children}</p>{action}</div>;
}

export function MoreMenu({ children }: { children: ReactNode }) { return <ActionMenu label="页面更多操作" triggerText="更多">{children}</ActionMenu>; }
