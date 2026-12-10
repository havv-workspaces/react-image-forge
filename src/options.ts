import type { ConvertOptions } from "./forge/types";

export interface UiOptions {
  target: string;
  quality: number;
  resize: boolean;
  maxWidth: string;
  maxHeight: string;
  svgWidth: string;
  /** Output size budget in KB; empty = off. Applies to jpeg and webp. */
  targetKb: string;
}

export const DEFAULT_OPTIONS: UiOptions = {
  target: "webp",
  quality: 80,
  resize: false,
  maxWidth: "",
  maxHeight: "",
  svgWidth: "1024",
  targetKb: "",
};

export const SVG_MIN = 16;
export const SVG_MAX = 16384;
const DIM_MAX = 65535;
export const TARGET_KB_MAX = 100_000;

/** Positive integer within [min, max] (clamped), or undefined when empty/invalid. */
export function parseDim(raw: string, min = 1, max = DIM_MAX): number | undefined {
  const s = raw.trim();
  if (!/^\d{1,9}$/.test(s)) return undefined;
  return Math.min(max, Math.max(min, Number(s)));
}

export function toConvertOptions(ui: UiOptions, target: string): ConvertOptions {
  const out: ConvertOptions = {
    target,
    quality: Math.min(100, Math.max(1, Math.round(ui.quality))),
    svgWidth: parseDim(ui.svgWidth, SVG_MIN, SVG_MAX) ?? 1024,
  };
  if (target === "jpeg" || target === "webp") {
    const kb = parseDim(ui.targetKb, 1, TARGET_KB_MAX);
    if (kb !== undefined) out.targetBytes = kb * 1024;
  }
  if (ui.resize) {
    const w = parseDim(ui.maxWidth);
    const h = parseDim(ui.maxHeight);
    if (w !== undefined) out.maxWidth = w;
    if (h !== undefined) out.maxHeight = h;
  }
  return out;
}
