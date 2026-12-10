import { useRef } from "react";
import { CURVE_X } from "../editor/model";

interface Props {
  values: number[];
  onChange: (values: number[]) => void;
  label: string;
  pointLabel: (n: number, total: number) => string;
}

const SIZE = 100;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Tone curve with five handles at fixed inputs; drag a handle or use the arrow keys (Shift for bigger steps). */
export function CurveEditor({ values, onChange, label, pointLabel }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const set = (i: number, y: number) => onChange(values.map((v, k) => (k === i ? Math.round(clamp01(y) * 1000) / 1000 : v)));
  const yFromPointer = (clientY: number) => {
    const r = svg.current!.getBoundingClientRect();
    return 1 - (clientY - r.top) / r.height;
  };
  const line = CURVE_X.map((x, i) => `${x * SIZE},${(1 - values[i]!) * SIZE}`).join(" ");
  return (
    <svg ref={svg} className="curve" viewBox={`-7 -7 ${SIZE + 14} ${SIZE + 14}`} role="group" aria-label={label}>
      <rect className="curve__bg" x="0" y="0" width={SIZE} height={SIZE} />
      <line className="curve__diag" x1="0" y1={SIZE} x2={SIZE} y2="0" />
      <polyline className="curve__line" points={line} />
      {CURVE_X.map((x, i) => (
        <circle
          key={x}
          className="curve__handle"
          cx={x * SIZE}
          cy={(1 - values[i]!) * SIZE}
          r="4.5"
          tabIndex={0}
          role="slider"
          aria-label={pointLabel(i + 1, CURVE_X.length)}
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(values[i]! * 100)}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            e.preventDefault();
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) set(i, yFromPointer(e.clientY));
          }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.1 : 0.02;
            if (e.key === "ArrowUp" || e.key === "ArrowRight") set(i, values[i]! + step);
            else if (e.key === "ArrowDown" || e.key === "ArrowLeft") set(i, values[i]! - step);
            else if (e.key === "Home") set(i, 0);
            else if (e.key === "End") set(i, 1);
            else if (e.key === "Delete" || e.key === "Backspace") set(i, CURVE_X[i]!);
            else return;
            e.preventDefault();
          }}
          onDoubleClick={() => set(i, CURVE_X[i]!)}
        />
      ))}
    </svg>
  );
}
