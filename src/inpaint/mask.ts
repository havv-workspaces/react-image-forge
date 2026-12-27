// The user's selection, kept as strokes and turned into a one-byte-per-pixel mask when needed.

export interface Stroke {
  tool: "lasso" | "brush" | "erase";
  /** Brush diameter in picture pixels (unused by the lasso). */
  size: number;
  /** In picture pixels; may leave the picture. */
  points: readonly (readonly [number, number])[];
}

/** The inside of the closed path (non-zero winding), sampled at pixel centres. */
function fill(out: Uint8Array, w: number, h: number, points: Stroke["points"]): void {
  if (points.length < 3) return;
  const edges: { x0: number; y0: number; x1: number; y1: number; dir: 1 | -1 }[] = [];
  let top = Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[(i + 1) % points.length]!;
    top = Math.min(top, ay);
    bottom = Math.max(bottom, ay);
    if (ay !== by) edges.push(ay < by ? { x0: ax, y0: ay, x1: bx, y1: by, dir: 1 } : { x0: bx, y0: by, x1: ax, y1: ay, dir: -1 });
  }
  for (let y = Math.max(0, Math.floor(top)); y < Math.min(h, Math.ceil(bottom)); y++) {
    const cy = y + 0.5;
    const crossings: { x: number; dir: number }[] = [];
    for (const e of edges) if (cy >= e.y0 && cy < e.y1) crossings.push({ x: e.x0 + ((cy - e.y0) / (e.y1 - e.y0)) * (e.x1 - e.x0), dir: e.dir });
    crossings.sort((a, b) => a.x - b.x);
    let winding = 0;
    for (let i = 0; i + 1 < crossings.length; i++) {
      winding += crossings[i]!.dir;
      if (winding === 0) continue;
      const from = Math.max(0, Math.ceil(crossings[i]!.x - 0.5));
      const to = Math.min(w, Math.ceil(crossings[i + 1]!.x - 0.5));
      if (to > from) out.fill(1, y * w + from, y * w + to);
    }
  }
}

/** Every pixel within `r` of the segment from a to b. */
function capsule(out: Uint8Array, w: number, h: number, a: readonly [number, number], b: readonly [number, number], r: number, value: 0 | 1): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0]) + r));
  const y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1]) + r));
  for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r)); y <= y1; y++) {
    for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r)); x <= x1; x++) {
      const px = x + 0.5 - a[0];
      const py = y + 0.5 - a[1];
      const t = len2 ? Math.min(1, Math.max(0, (px * dx + py * dy) / len2)) : 0;
      if ((px - t * dx) ** 2 + (py - t * dy) ** 2 <= r * r) out[y * w + x] = value;
    }
  }
}

/** 1 = selected. Later strokes win. */
export function rasterise(strokes: readonly Stroke[], w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (const s of strokes) {
    if (s.tool === "lasso") fill(out, w, h, s.points);
    else {
      const r = Math.max(0.75, s.size / 2);
      const value = s.tool === "brush" ? 1 : 0;
      for (let i = 0; i < s.points.length; i++) capsule(out, w, h, s.points[i]!, s.points[i + 1] ?? s.points[i]!, r, value);
    }
  }
  return out;
}

/** Whether a stroke marks any pixel of the picture: a tap with the lasso, or a line outside it, does not. */
export const selects = (stroke: Stroke, w: number, h: number): boolean => rasterise([stroke], w, h).includes(1);
