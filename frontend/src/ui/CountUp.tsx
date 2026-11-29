import { useEffect, useState } from "react";

export function CountUp({ value }: { value: number }) {
  const [displayed, setDisplayed] = useState(() => window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches ? 0 : value);
  useEffect(() => {
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let frame: number;
    const start = performance.now();
    const tick = () => {
      const progress = Math.min((performance.now() - start) / 400, 1);
      setDisplayed(Math.round(value * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    const finish = () => {
      cancelAnimationFrame(frame);
      setDisplayed(value);
    };
    if (motion?.matches) finish();
    else frame = requestAnimationFrame(tick);
    motion?.addEventListener?.("change", finish);
    return () => {
      cancelAnimationFrame(frame);
      motion?.removeEventListener?.("change", finish);
    };
  }, [value]);
  return <span className="ui-count-up" aria-label={String(value)}>{displayed}</span>;
}
