import { useState, type ReactNode } from "react";

type ChartPoint = { x: number; y: number; text: string; range?: [number, number]; hideReference?: boolean };

export function ChartPlot({ className, points, children }: { className: string; points: ChartPoint[]; children: ReactNode }) {
  const [hover, setHover] = useState<{ point: ChartPoint; left: number; top: number; flip: boolean }>();
  return <div className={`ui-chart-plot ${className}`} onPointerLeave={() => setHover(undefined)}
    onPointerMove={event => {
      const rect = event.currentTarget.getBoundingClientRect();
      const left = event.clientX - rect.left;
      const top = event.clientY - rect.top;
      const distance = (point: ChartPoint) => (point.x * rect.width / 100 - left) ** 2
        + (point.y * rect.height / 100 - top) ** 2;
      const percent = left / rect.width * 100;
      const point = points.find(item => item.range && item.range[0] <= percent && percent < item.range[1])
        ?? points.reduce<ChartPoint | undefined>((closest, item) =>
          !closest || distance(item) < distance(closest) ? item : closest, undefined);
      setHover(point && { point, left, top: Math.min(top, rect.height - 44), flip: left > rect.width / 2 });
    }}>
    {children}
    {hover && <>
      {!hover.point.hideReference && <span aria-hidden="true" className="ui-chart-reference" style={{ left: `${hover.point.x}%` }} />}
      <span aria-hidden="true" className={`ui-chart-tooltip${hover.flip ? " flip" : ""}`}
        style={{ left: hover.left, top: hover.top }}>{hover.point.text}</span>
    </>}
  </div>;
}
