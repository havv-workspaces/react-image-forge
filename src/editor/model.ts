import { sanitize, type Recipe } from "./recipe";

/** X positions of the curve handles in the editor (the recipe itself accepts any points). */
/** Largest crop margin, and the most two opposite margins may add up to, in percent. */
export const MAX_CROP = 90;

export const CURVE_X = [0, 0.25, 0.5, 0.75, 1] as const;

/** What the editor's controls hold. Crop is margins in percent of the picture, so it means the same at any size. */
export interface Controls {
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  cropL: number;
  cropT: number;
  cropR: number;
  cropB: number;
  exposure: number;
  contrast: number;
  saturation: number;
  temperature: number;
  /** Output of the curve at each of `CURVE_X`. */
  curve: number[];
}

export const defaultControls = (): Controls => ({
  rotate: 0,
  flipH: false,
  flipV: false,
  cropL: 0,
  cropT: 0,
  cropR: 0,
  cropB: 0,
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  curve: [...CURVE_X],
});

/** The recipe for a picture of `w` x `h` pixels (the preview uses its own size, the export the full one). */
export function buildRecipe(c: Controls, w: number, h: number): Recipe {
  const hasCrop = c.cropL > 0 || c.cropT > 0 || c.cropR > 0 || c.cropB > 0;
  let crop: Recipe["crop"] = null;
  if (hasCrop) {
    const x = Math.min(w - 1, Math.round((c.cropL / 100) * w));
    const y = Math.min(h - 1, Math.round((c.cropT / 100) * h));
    const right = Math.round((c.cropR / 100) * w);
    const bottom = Math.round((c.cropB / 100) * h);
    crop = { x, y, w: Math.max(1, Math.min(w - x, w - x - right)), h: Math.max(1, Math.min(h - y, h - y - bottom)) };
  }
  const moved = c.curve.some((y, i) => Math.abs(y - CURVE_X[i]!) > 1e-9);
  return sanitize({
    v: 1,
    crop,
    rotate: c.rotate,
    flipH: c.flipH,
    flipV: c.flipV,
    exposure: c.exposure,
    contrast: c.contrast,
    saturation: c.saturation,
    temperature: c.temperature,
    curve: moved ? CURVE_X.map((x, i) => [x, c.curve[i]!]) : [],
  });
}

/** Controls for a stored recipe, read against the picture's real size. */
export function controlsFromRecipe(r: Recipe, w: number, h: number): Controls {
  const d = defaultControls();
  const crop = r.crop;
  const pct = (px: number, of: number) => Math.round(Math.min(100, Math.max(0, (px / of) * 100)) * 10) / 10;
  const raw = crop && w > 0 && h > 0 ? { l: pct(crop.x, w), t: pct(crop.y, h), r: pct(Math.max(0, w - crop.x - crop.w), w), b: pct(Math.max(0, h - crop.y - crop.h), h) } : { l: 0, t: 0, r: 0, b: 0 };
  // the sliders keep opposite margins within 90 % of each other: a stored crop narrower than that is shown at the limit
  const margins = { l: Math.min(raw.l, MAX_CROP), t: Math.min(raw.t, MAX_CROP), r: Math.min(raw.r, MAX_CROP - Math.min(raw.l, MAX_CROP)), b: Math.min(raw.b, MAX_CROP - Math.min(raw.t, MAX_CROP)) };
  return {
    ...d,
    rotate: r.rotate,
    flipH: r.flipH,
    flipV: r.flipV,
    cropL: margins.l,
    cropT: margins.t,
    cropR: margins.r,
    cropB: margins.b,
    exposure: r.exposure,
    contrast: r.contrast,
    saturation: r.saturation,
    temperature: r.temperature,
    curve: r.curve.length >= 2 ? CURVE_X.map((x) => Math.round(curveAt(r.curve, x) * 1000) / 1000) : d.curve,
  };
}

/** Linear read of a recipe's curve (only used to place the editor's handles). */
function curveAt(points: [number, number][], x: number): number {
  if (x <= points[0]![0]) return points[0]![1];
  const last = points[points.length - 1]!;
  if (x >= last[0]) return last[1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i]!;
    if (x <= x1) {
      const [x0, y0] = points[i - 1]!;
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return x;
}

