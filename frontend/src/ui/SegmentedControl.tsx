import { useRef } from "react";
import { useSelectionIndicator } from "./selectionIndicator";

type Segment = {
  key: string;
  label: string;
  disabled?: boolean;
  baseline?: boolean;
  online?: boolean;
};

export function SegmentedControl({ label, options, selected, draft = false, onChange }: {
  label: string;
  options: Segment[];
  selected?: string;
  draft?: boolean;
  onChange: (key: string) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  useSelectionIndicator(track, "", '[aria-checked="true"]', options);
  const tabStop = options.find(option => option.key === selected && !option.disabled) ?? options.find(option => !option.disabled);
  return <div className="ui-pg-seg ui-segmented" role="radiogroup" aria-label={label} ref={track} data-draft={draft ? "" : undefined}
    onKeyDown={event => {
      const direction = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (direction == null) return;
      const available = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
      const current = available.indexOf(document.activeElement as HTMLButtonElement);
      if (current < 0) return;
      const next = available[(current + direction + available.length) % available.length];
      event.preventDefault();
      next.focus();
      next.click();
    }}>
    {options.map(option => <button key={option.key} type="button" role="radio" aria-checked={option.key === selected}
      className={option.online ? "online" : undefined} disabled={option.disabled}
      tabIndex={option === tabStop ? 0 : -1}
      aria-label={[option.label, option.baseline && "Baseline 使用此值", option.online && "当前线上使用此值"].filter(Boolean).join("；")}
      onClick={() => onChange(option.key)}>
      {option.label}
      {(option.baseline || option.online) && <span className="ui-segment-marks" aria-hidden="true">
        {option.baseline && <i className="dot base" />}{option.online && <i className="dot online" />}
      </span>}
    </button>)}
  </div>;
}
