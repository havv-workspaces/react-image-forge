// Which frames of a video are worth training on, judged from their cut-out masks (D17: the whole frame goes to the pose
// search, the mask only to training, so a frame whose mask is empty, a speck, or cut off by the frame's edge is left
// out). Pure; the model that makes the masks runs in masks.worker.ts.

export const MASK_LIMITS = {
  /** A mask byte at or above this is subject (the middle of the soft edge). */
  threshold: 128,
  /** Under this share of the picture nothing was found (noise). */
  emptyCoverage: 0.002,
  /** Under this share the subject is too small to train on. */
  minCoverage: 0.02,
  /** Over this share of the picture's border touched by the subject, it is cut off by the frame; a brush of a few pixels is fine. */
  maxEdge: 0.1,
} as const;

export interface MaskStats {
  /** Share of the picture that is subject, 0..1. */
  coverage: number;
  /** Share of the border pixels that are subject, 0..1. */
  edge: number;
}

export function maskStats(mask: Uint8Array, w: number, h: number): MaskStats {
  if (w < 1 || h < 1 || mask.length !== w * h) throw new Error("bad_mask");
  let on = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]! >= MASK_LIMITS.threshold) on++;
  let edgeOn = 0;
  let edgeN = 0;
  const border = (i: number) => {
    edgeN++;
    if (mask[i]! >= MASK_LIMITS.threshold) edgeOn++;
  };
  for (let x = 0; x < w; x++) {
    border(x);
    if (h > 1) border((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    border(y * w);
    if (w > 1) border(y * w + w - 1);
  }
  return { coverage: on / mask.length, edge: edgeOn / edgeN };
}

export type MaskVerdict = "ok" | "empty" | "small" | "edge";

export function judgeMask(s: MaskStats): MaskVerdict {
  if (s.coverage < MASK_LIMITS.emptyCoverage) return "empty";
  if (s.coverage < MASK_LIMITS.minCoverage) return "small";
  if (s.edge > MASK_LIMITS.maxEdge) return "edge";
  return "ok";
}

export interface MaskSelection {
  keep: number[];
  dropped: { index: number; verdict: Exclude<MaskVerdict, "ok"> }[];
}

export function selectByMask(stats: readonly MaskStats[]): MaskSelection {
  const out: MaskSelection = { keep: [], dropped: [] };
  stats.forEach((s, index) => {
    const verdict = judgeMask(s);
    if (verdict === "ok") out.keep.push(index);
    else out.dropped.push({ index, verdict });
  });
  return out;
}
