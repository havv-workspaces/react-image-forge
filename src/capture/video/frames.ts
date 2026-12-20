// Turning a video of a walk around an object into the 30-80 still frames a reconstruction needs. Nobody takes 50
// photos by hand, but everybody can film a slow circle. The planning and the choice of frames are pure (tested here);
// reading the video itself is in extract.ts.
import { hamming, type Hash64 } from "../duplicates";

export const VIDEO_LIMITS = {
  /** Shorter than this cannot go round an object. */
  minSeconds: 3,
  /** Under this the video is accepted but the user is told to film longer and slower. */
  shortSeconds: 8,
  /** Fewer kept frames than this is too little to reconstruct from. */
  minUsableFrames: 20,
  maxSeconds: 180,
  maxBytes: 500 * 1024 * 1024,
  minFrames: 30,
  maxFrames: 100,
  /** Spike S4 (splat.js, RTX 5060, a 12 s handheld orbit): 72 frames at 6 fps all got a camera pose, 29 frames at 2.4 fps only 13. Neighbouring frames must overlap a lot. */
  framesPerSecond: 6,
  /** Frames looked at in each window; the sharpest one is kept. */
  candidatesPerWindow: 3,
  /** The first and last moments are usually the hand starting and stopping. */
  edgeTrimSeconds: 0.25,
  /** The longest side of a kept frame (the pose search works at this size, ADR in docs/object-capture/10-phase2-plan.md). */
  frameLongSide: 1600,
  /** Frames whose picture differs from the previous kept one by this many bits or fewer (of 64) count as the same: a paused camera, not a new angle. */
  duplicateDistance: 2,
  /** A window whose best frame is this much softer than the typical window is left out. */
  blurFraction: 0.5,
} as const;

/** How many frames to keep from a video of this length. Throws `video_too_short`, `video_too_long`, `video_unreadable`. */
export function targetFrameCount(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error("video_unreadable");
  if (durationSec < VIDEO_LIMITS.minSeconds) throw new Error("video_too_short");
  if (durationSec > VIDEO_LIMITS.maxSeconds) throw new Error("video_too_long");
  return Math.min(VIDEO_LIMITS.maxFrames, Math.max(VIDEO_LIMITS.minFrames, Math.round(durationSec * VIDEO_LIMITS.framesPerSecond)));
}

export type FrameWarning = "short_video" | "few_frames";
/** What to tell the user about a finished extraction (it is still handed over: they decide). */
export function frameWarnings(r: { durationSec: number; kept: number }): FrameWarning[] {
  const out: FrameWarning[] = [];
  if (r.durationSec < VIDEO_LIMITS.shortSeconds) out.push("short_video");
  if (r.kept < VIDEO_LIMITS.minUsableFrames) out.push("few_frames");
  return out;
}

export interface Window {
  start: number;
  end: number;
}
/** `count` equal back-to-back windows over the video, minus the trim at both ends. */
export function planWindows(durationSec: number, count: number): Window[] {
  const from = VIDEO_LIMITS.edgeTrimSeconds;
  const span = Math.max(0, durationSec - 2 * VIDEO_LIMITS.edgeTrimSeconds);
  return Array.from({ length: count }, (_, i) => ({ start: from + (span * i) / count, end: from + (span * (i + 1)) / count }));
}

/** Times to look at inside a window: the middle of `n` equal slots (never the very first or last moment). */
export function candidateTimes(w: Window, n: number): number[] {
  return Array.from({ length: n }, (_, i) => w.start + ((w.end - w.start) * (i + 0.5)) / n);
}

export interface Candidate {
  window: number;
  time: number;
  /** Higher is sharper (qc.ts `sharpnessRatio`). */
  sharpness: number;
  hash: Hash64;
}
export interface Chosen {
  kept: Candidate[];
  droppedBlur: number;
  droppedDuplicate: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** The sharpest candidate of each window; windows that are blurry for the whole stretch and repeats of the previous picture are dropped. */
export function chooseFrames(cands: readonly Candidate[], opts: { duplicateDistance?: number; blurFraction?: number } = {}): Chosen {
  const dupDistance = opts.duplicateDistance ?? VIDEO_LIMITS.duplicateDistance;
  const blurFraction = opts.blurFraction ?? VIDEO_LIMITS.blurFraction;
  const best = new Map<number, Candidate>();
  for (const c of cands) {
    const cur = best.get(c.window);
    if (!cur || c.sharpness > cur.sharpness) best.set(c.window, c);
  }
  let bests = [...best.values()].sort((a, b) => a.time - b.time);
  let droppedBlur = 0;
  const typical = bests.length ? median(bests.map((c) => c.sharpness)) : 0;
  if (typical > 0) {
    const kept = bests.filter((c) => c.sharpness >= blurFraction * typical);
    droppedBlur = bests.length - kept.length;
    bests = kept;
  }
  const kept: Candidate[] = [];
  let droppedDuplicate = 0;
  for (const c of bests) {
    const prev = kept.at(-1);
    if (prev && hamming(prev.hash, c.hash) <= dupDistance) {
      droppedDuplicate++;
      if (c.sharpness > prev.sharpness) kept[kept.length - 1] = c;
    } else kept.push(c);
  }
  return { kept, droppedBlur, droppedDuplicate };
}
