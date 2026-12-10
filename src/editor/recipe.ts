/** The edit recipe: the same names and ranges as the Rust `Recipe` (camelCase), so it can be sent as is. */
export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Recipe {
  v: 1;
  crop: CropRect | null;
  /** Clockwise quarter turns in degrees. */
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  /** -3..3 EV. */
  exposure: number;
  /** -1..1. */
  contrast: number;
  /** -1..1 (-1 is grey). */
  saturation: number;
  /** -1..1 (positive is warmer). */
  temperature: number;
  /** Tone curve points [input, output] in 0..1, at most 16; fewer than two usable points means no curve. */
  curve: [number, number][];
}

export const MAX_CURVE_POINTS = 16;

export const defaultRecipe = (): Recipe => ({
  v: 1,
  crop: null,
  rotate: 0,
  flipH: false,
  flipV: false,
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  curve: [],
});

const clamp = (v: unknown, lo: number, hi: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);

/** Sorted in-range points with strictly increasing x, or [] when the curve is unusable or the corner-to-corner line. */
export function cleanCurve(points: unknown): [number, number][] {
  if (!Array.isArray(points) || points.length < 2 || points.length > MAX_CURVE_POINTS) return [];
  const p: [number, number][] = [];
  for (const q of points) {
    if (!Array.isArray(q) || q.length !== 2 || !Number.isFinite(q[0]) || !Number.isFinite(q[1])) return [];
    p.push([Math.min(1, Math.max(0, q[0] as number)), Math.min(1, Math.max(0, q[1] as number))]);
  }
  p.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < p.length; i++) if (p[i]![0] <= p[i - 1]![0]) return [];
  if (p.length === 2 && p[0]![0] === 0 && p[0]![1] === 0 && p[1]![0] === 1 && p[1]![1] === 1) return [];
  return p;
}

/**
 * Any stored or user-made value into a valid recipe: missing fields take their defaults (an older saved recipe still
 * loads), numbers are clamped, a rotation that is not a quarter turn is dropped. Never throws.
 */
export function sanitize(input: unknown): Recipe {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const d = defaultRecipe();
  const turns = typeof r.rotate === "number" && Number.isFinite(r.rotate) && r.rotate % 90 === 0 ? ((r.rotate % 360) + 360) % 360 : 0;
  const c = r.crop as Record<string, unknown> | null | undefined;
  const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(0xffff_ffff, Math.trunc(v))) : undefined);
  const crop = c && typeof c === "object" && [int(c.x), int(c.y), int(c.w), int(c.h)].every((n) => n !== undefined) ? { x: int(c.x)!, y: int(c.y)!, w: int(c.w)!, h: int(c.h)! } : null;
  return {
    ...d,
    crop,
    rotate: turns as Recipe["rotate"],
    flipH: r.flipH === true,
    flipV: r.flipV === true,
    exposure: clamp(r.exposure, -3, 3),
    contrast: clamp(r.contrast, -1, 1),
    saturation: clamp(r.saturation, -1, 1),
    temperature: clamp(r.temperature, -1, 1),
    curve: cleanCurve(r.curve),
  };
}

/** True when applying the recipe changes nothing (mirrors the Rust `is_identity`). */
export function isIdentity(recipe: Recipe): boolean {
  const r = sanitize(recipe);
  return r.crop === null && r.rotate === 0 && !r.flipH && !r.flipV && r.exposure === 0 && r.contrast === 0 && r.saturation === 0 && r.temperature === 0 && r.curve.length === 0;
}

/** The recipe as sent to the converter: null when it changes nothing. */
export function toOption(recipe: Recipe): Recipe | null {
  const r = sanitize(recipe);
  return isIdentity(r) ? null : r;
}
