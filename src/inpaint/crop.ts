// Which square crops of the picture the model is run on, and what goes into each.
import { distanceToSet } from "../lib/distance";

/** The selection grows by this many pixels, so no rim of the object is left. */
export const GROW = 6;
export const MIN_SIDE = 512;
/** A crop wider than this is shrunk so much that the fill looks soft. */
export const WARN_SIDE = 1024;
export const MAX_SIDE = 4096;
export const MAX_PATCHES = 8;
/** Selected pixels are grouped on cells of this size. */
const CELL = 8;

export interface Patch {
  /** May be negative when the picture is smaller than the crop. */
  x: number;
  y: number;
  side: number;
}

interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The pixel bounds of each connected group of selected cells. */
function groups(mask: Uint8Array, w: number, h: number): Bounds[] {
  const cw = Math.ceil(w / CELL);
  const ch = Math.ceil(h / CELL);
  const cells = new Array<Bounds | undefined>(cw * ch);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      const i = Math.floor(y / CELL) * cw + Math.floor(x / CELL);
      const c = cells[i];
      if (!c) cells[i] = { x0: x, y0: y, x1: x, y1: y };
      else {
        c.x0 = Math.min(c.x0, x);
        c.x1 = Math.max(c.x1, x);
        c.y1 = y;
      }
    }
  }
  const out: Bounds[] = [];
  const seen = new Uint8Array(cells.length);
  for (let start = 0; start < cells.length; start++) {
    if (!cells[start] || seen[start]) continue;
    seen[start] = 1;
    const stack = [start];
    const all = { ...cells[start]! };
    while (stack.length) {
      const i = stack.pop()!;
      join(all, cells[i]!);
      const cx = i % cw;
      const cy = (i - cx) / cw;
      for (let y = Math.max(0, cy - 1); y <= Math.min(ch - 1, cy + 1); y++) {
        for (let x = Math.max(0, cx - 1); x <= Math.min(cw - 1, cx + 1); x++) {
          const j = y * cw + x;
          if (!cells[j] || seen[j]) continue;
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    out.push(all);
  }
  return out;
}

function join(into: Bounds, b: Bounds): void {
  into.x0 = Math.min(into.x0, b.x0);
  into.y0 = Math.min(into.y0, b.y0);
  into.x1 = Math.max(into.x1, b.x1);
  into.y1 = Math.max(into.y1, b.y1);
}

/** The square crop for a selected area: about twice its size, at least MIN_SIDE, inside the picture where it fits. */
function cropFor(b: Bounds, w: number, h: number): Patch {
  const size = Math.max(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1);
  const side = Math.max(MIN_SIDE, size + 2 * GROW, Math.min(2 * size, Math.max(w, h), MAX_SIDE));
  const start = (lo: number, hi: number, limit: number) =>
    side > limit ? Math.floor((limit - side) / 2) : Math.min(limit - side, Math.max(0, Math.floor((lo + hi + 1 - side) / 2)));
  return { x: start(b.x0, b.x1, w), y: start(b.y0, b.y1, h), side };
}

const overlap = (a: Patch, b: Patch) => a.x < b.x + b.side && b.x < a.x + a.side && a.y < b.y + b.side && b.y < a.y + a.side;

/** The crops to run; overlapping ones become one. Throws `inpaint_too_many` or `inpaint_too_large`. */
export function planPatches(mask: Uint8Array, w: number, h: number): Patch[] {
  const list = groups(mask, w, h).map((bounds) => ({ bounds, patch: cropFor(bounds, w, h) }));
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < list.length && !merged; i++) {
      for (let j = i + 1; j < list.length && !merged; j++) {
        if (!overlap(list[i]!.patch, list[j]!.patch)) continue;
        join(list[i]!.bounds, list[j]!.bounds);
        list[i]!.patch = cropFor(list[i]!.bounds, w, h);
        list.splice(j, 1);
        merged = true;
      }
    }
  }
  if (list.length > MAX_PATCHES) throw new Error("inpaint_too_many");
  if (list.some((e) => e.patch.side > MAX_SIDE)) throw new Error("inpaint_too_large");
  return list.map((e) => e.patch);
}

/** A coordinate reflected back into 0..n-1, as often as needed. */
function mirror(v: number, n: number): number {
  const m = ((v % (2 * n)) + 2 * n) % (2 * n);
  return m < n ? m : 2 * n - 1 - m;
}

/** The crop's pixels; what lies outside the picture mirrors its rim. */
export function cutPatch(rgba: Uint8ClampedArray, w: number, h: number, p: Patch): Uint8ClampedArray {
  const out = new Uint8ClampedArray(p.side * p.side * 4);
  const xs = Array.from({ length: p.side }, (_, i) => mirror(p.x + i, w) * 4);
  for (let y = 0; y < p.side; y++) {
    const row = mirror(p.y + y, h) * w * 4;
    for (let x = 0; x < p.side; x++) {
      const from = row + xs[x]!;
      out.set(rgba.subarray(from, from + 4), (y * p.side + x) * 4);
    }
  }
  return out;
}

/** The crop's selection, mirrored like the picture so no copy of the object stays visible. Cheap: the page does this. */
export function cutSelection(mask: Uint8Array, w: number, h: number, p: Patch): Uint8Array {
  const set = new Uint8Array(p.side * p.side);
  for (let y = 0; y < p.side; y++) {
    const row = mirror(p.y + y, h) * w;
    for (let x = 0; x < p.side; x++) set[y * p.side + x] = mask[row + mirror(p.x + x, w)]!;
  }
  return set;
}

/** What to paint: the selection grown by GROW. A distance transform over the whole crop, so the worker does it. */
export function growHole(selection: Uint8Array, side: number): Uint8Array {
  const d = distanceToSet(selection, side, side);
  const out = new Uint8Array(side * side);
  for (let i = 0; i < out.length; i++) out[i] = d[i]! <= GROW ? 1 : 0;
  return out;
}

export const cutHole = (mask: Uint8Array, w: number, h: number, p: Patch): Uint8Array => growHole(cutSelection(mask, w, h, p), p.side);

/** A smaller copy of a mask; a cell is set when any pixel it covers is. */
export function shrinkMask(hole: Uint8Array, side: number, to: number): Uint8Array {
  const out = new Uint8Array(to * to);
  for (let y = 0; y < side; y++) {
    const row = Math.floor((y * to) / side) * to;
    for (let x = 0; x < side; x++) if (hole[y * side + x]) out[row + Math.floor((x * to) / side)] = 1;
  }
  return out;
}
