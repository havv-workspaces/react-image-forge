// The pixel logic of a sticker over alpha planes (one byte per pixel): what to keep, where to put it, the outline.
// The drawing itself is the worker's.
import { distanceToSet } from "../lib/distance";
import type { Preset } from "./presets";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Placement {
  canvasW: number;
  canvasH: number;
  /** Where the picture is drawn and at what size. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Outline width in canvas pixels. */
  strokePx: number;
  /** Drawn size over box size. */
  scale: number;
}

/** A pixel this opaque counts as part of the subject. */
const SOLID = 128;
/** A pixel this opaque still shows (soft edges). */
const VISIBLE = 16;
/** Clear pixels kept outside the outline in a square frame. */
const MARGIN = 8;

/** Removes stray islands: 8-connected areas whose solid pixels number under 0.5 % of the largest area's. */
export function dropSpecks(alpha: Uint8Array, w: number, h: number): Uint8Array {
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const sizes: number[] = [0];
  let largest = 0;
  for (let start = 0; start < alpha.length; start++) {
    if (label[start] || alpha[start]! < VISIBLE) continue;
    const id = sizes.length;
    let top = 0;
    let solid = 0;
    label[start] = id;
    stack[top++] = start;
    while (top > 0) {
      const i = stack[--top]!;
      if (alpha[i]! >= SOLID) solid++;
      const x = i % w;
      const y = (i - x) / w;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
          const j = ny * w + nx;
          if (label[j] || alpha[j]! < VISIBLE) continue;
          label[j] = id;
          stack[top++] = j;
        }
      }
    }
    sizes.push(solid);
    if (solid > largest) largest = solid;
  }
  const out = alpha.slice();
  if (largest === 0) return out;
  const min = largest * 0.005;
  for (let i = 0; i < out.length; i++) if (label[i] && sizes[label[i]!]! < min) out[i] = 0;
  return out;
}

/** The bounds of every pixel that shows, and whether any is solid enough to be a subject. */
function bounds(alpha: Uint8Array, w: number, h: number): { box: Box | null; solid: boolean } {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  let solid = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = alpha[y * w + x]!;
      if (a < VISIBLE) continue;
      if (a >= SOLID) solid = true;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  return { box: x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, solid };
}

/** The box of a cut-out subject; null when nothing is solid enough to be one. */
export function subjectBox(alpha: Uint8Array, w: number, h: number): Box | null {
  const b = bounds(alpha, w, h);
  return b.solid ? b.box : null;
}

/** The box of a kept picture: whatever shows, however faint. */
export const visibleBox = (alpha: Uint8Array, w: number, h: number): Box | null => bounds(alpha, w, h).box;

/** Where a subject of `box` size goes; `stroke` is given in pixels of a 512 frame. */
export function place(box: { w: number; h: number }, preset: Preset, stroke: number): Placement {
  const strokePx = (stroke * preset.side) / 512;
  const pad = Math.ceil(strokePx) + (preset.frame === "square" ? MARGIN : 0);
  const scale = (preset.side - 2 * pad) / Math.max(box.w, box.h);
  const w = Math.max(1, Math.round(box.w * scale));
  const h = Math.max(1, Math.round(box.h * scale));
  const canvasW = preset.frame === "square" ? preset.side : w + 2 * pad;
  const canvasH = preset.frame === "square" ? preset.side : h + 2 * pad;
  return { canvasW, canvasH, x: Math.floor((canvasW - w) / 2), y: Math.floor((canvasH - h) / 2), w, h, strokePx, scale };
}

/**
 * Coverage (0..255) of an outline `radius` pixels wide around the solid shape, one anti-aliased pixel at its edge.
 * It reaches no further than that into what shows, so a see-through area deep inside the picture stays see-through.
 */
export function outline(alpha: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const out = new Uint8Array(w * h);
  if (!(radius > 0)) return out;
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < solid.length; i++) solid[i] = alpha[i]! >= SOLID ? 1 : 0;
  const d = distanceToSet(solid, w, h);
  const clear = new Uint8Array(w * h);
  for (let i = 0; i < clear.length; i++) clear[i] = alpha[i]! < VISIBLE ? 1 : 0;
  const inward = distanceToSet(clear, w, h);
  for (let i = 0; i < out.length; i++) if (inward[i]! <= radius + 1) out[i] = Math.round(255 * Math.min(1, Math.max(0, radius + 1 - d[i]!)));
  return out;
}

/** An alpha plane for rounded corners, radius 12 % of the shorter side. */
export function roundCorners(w: number, h: number): Uint8Array {
  const r = Math.round(Math.min(w, h) * 0.12);
  const out = new Uint8Array(w * h).fill(255);
  for (let y = 0; y < h; y++) {
    const dy = Math.max(r - (y + 0.5), y + 0.5 - (h - r), 0);
    if (dy === 0) continue;
    for (let x = 0; x < w; x++) {
      const dx = Math.max(r - (x + 0.5), x + 0.5 - (w - r), 0);
      if (dx === 0) continue;
      out[y * w + x] = Math.round(255 * Math.min(1, Math.max(0, r + 0.5 - Math.hypot(dx, dy))));
    }
  }
  return out;
}

/** Composites straight-alpha `rgba` over a white layer whose alpha is `under` (the outline), in place. */
export function layOver(rgba: Uint8ClampedArray, under: Uint8Array): void {
  for (let i = 0; i < under.length; i++) {
    const top = rgba[i * 4 + 3]! / 255;
    const bottom = (under[i]! / 255) * (1 - top);
    const a = top + bottom;
    if (bottom === 0) continue;
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.round((rgba[i * 4 + c]! * top + 255 * bottom) / a);
    rgba[i * 4 + 3] = Math.round(255 * a);
  }
}
