import { useLayoutEffect, type RefObject } from "react";

export function useSelectionIndicator(host: RefObject<HTMLElement>, trackSelector: string, selectedSelector: string, selection: unknown) {
  useLayoutEffect(() => {
    const root = host.current;
    const track = trackSelector ? root?.querySelector<HTMLElement>(trackSelector) : root;
    if (!track) return;
    const selected = track.querySelector<HTMLElement>(selectedSelector);
    if (!selected) {
      delete track.dataset.indicator;
      return;
    }
    const measure = () => {
      const item = selected.getBoundingClientRect();
      const origin = track.getBoundingClientRect();
      track.style.setProperty("--selection-x", `${item.left - origin.left + track.scrollLeft}px`);
      track.style.setProperty("--selection-width", `${item.width}px`);
      track.dataset.indicator = "";
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    for (const button of track.querySelectorAll("button")) observer.observe(button);
    return () => observer.disconnect();
  }, [host, trackSelector, selectedSelector, selection]);
}
