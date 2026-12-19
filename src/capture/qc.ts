// Quality checks on a photo BEFORE any GPU work. Pure functions on a small RGBA thumbnail (long side <= 512),
// so they run in a unit test and take a few milliseconds in the page.
//
// Thresholds come from 8 real photos (a speaker, shot from 8 sides) and from the same pictures blurred on
// purpose, see docs/object-capture/spikes/README.md. They are a starting point, not a standard.

export interface Thumb {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}
/** Closed list of codes (the page maps each to a translated message). */
export type QcCode = "qc.small" | "qc.blur" | "qc.dark" | "qc.bright";
export type QcLevel = "ok" | "warn" | "error";
export interface QcCheck {
  code: QcCode;
  level: "warn" | "error";
  /** The measured number: short side in px, sharpness ratio, or mean brightness (0-255). */
  value: number;
}
export interface QcResult {
  level: QcLevel;
  checks: QcCheck[];
  sharpness: number;
}

export const THRESHOLDS = {
  /**
   * Laplacian variance (0-255 luma) below which a picture has no detail left, only noise: an extreme blur leaves
   * a flat picture, and noise reads as "sharp" in the ratio. Sharp photos measured 68 or more; heavy blurs under 4.
   */
  minDetail: 4,
  /** Below this ratio the picture is out of focus: Fast would build a lump. */
  sharpError: 3,
  /** Below this it is slightly soft. Sharp photos measured 10 to 35; a mild blur still reads about 9. */
  sharpWarn: 8,
  /** The 3D model reads a 512 px picture: below 512 it is stretched, below 256 there is too little to go on. */
  smallWarn: 512,
  smallError: 256,
  /** Mean brightness of the WHOLE picture. Not "share of white pixels": a product on seamless white is fine. */
  dark: 20,
  bright: 250,
} as const;

function luma({ rgba, width, height }: Thumb): Float64Array {
  const y = new Float64Array(width * height);
  for (let i = 0; i < y.length; i++) y[i] = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!;
  return y;
}

/** Variance of the 4-neighbour Laplacian over the interior pixels. */
function laplacianVariance(y: Float64Array, w: number, h: number): number {
  const n = (w - 2) * (h - 2);
  let sum = 0, sumSq = 0;
  for (let r = 1; r < h - 1; r++)
    for (let c = 1; c < w - 1; c++) {
      const i = r * w + c;
      const l = y[i - w]! + y[i + w]! + y[i - 1]! + y[i + 1]! - 4 * y[i]!;
      sum += l;
      sumSq += l * l;
    }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

function box3(y: Float64Array, w: number, h: number): Float64Array {
  const ow = w - 2, oh = h - 2, out = new Float64Array(ow * oh);
  for (let r = 0; r < oh; r++)
    for (let c = 0; c < ow; c++) {
      let s = 0;
      for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) s += y[(r + dr) * w + c + dc]!;
      out[r * ow + c] = s / 9;
    }
  return out;
}

/**
 * How much of the picture's fine detail is lost by blurring it once more: large for a sharp picture, near 1 for
 * one that is already blurred. Unlike the raw Laplacian variance it hardly depends on the subject, so a clean
 * product shot on a plain background is not mistaken for a blurry one. 0 means "no detail to measure".
 */
export function sharpnessRatio(t: Thumb): number {
  if (t.width < 5 || t.height < 5) return 0;
  const y = luma(t);
  const v0 = laplacianVariance(y, t.width, t.height);
  if (v0 < THRESHOLDS.minDetail) return 0;
  const v1 = laplacianVariance(box3(y, t.width, t.height), t.width - 2, t.height - 2);
  return Math.min(v0 / Math.max(v1, 1e-9), 1000);
}

function meanBrightness(t: Thumb): number {
  const y = luma(t);
  let s = 0;
  for (const v of y) s += v;
  return s / y.length;
}

/** `original` is the size of the photo itself (the thumbnail is only what is measured). */
export function assessPhoto(thumb: Thumb, original: { width: number; height: number }): QcResult {
  const checks: QcCheck[] = [];
  const short = Math.min(original.width, original.height);
  if (short < THRESHOLDS.smallError) checks.push({ code: "qc.small", level: "error", value: short });
  else if (short < THRESHOLDS.smallWarn) checks.push({ code: "qc.small", level: "warn", value: short });

  const sharpness = sharpnessRatio(thumb);
  if (sharpness < THRESHOLDS.sharpError) checks.push({ code: "qc.blur", level: "error", value: sharpness });
  else if (sharpness < THRESHOLDS.sharpWarn) checks.push({ code: "qc.blur", level: "warn", value: sharpness });

  const mean = meanBrightness(thumb);
  if (mean < THRESHOLDS.dark) checks.push({ code: "qc.dark", level: "warn", value: mean });
  else if (mean > THRESHOLDS.bright) checks.push({ code: "qc.bright", level: "warn", value: mean });

  const level: QcLevel = checks.some((c) => c.level === "error") ? "error" : checks.length ? "warn" : "ok";
  return { level, checks, sharpness };
}
