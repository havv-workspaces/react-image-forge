// The pure parts of the high-quality build (D17): how long to train, how far along a run is, and whether the camera
// solve found enough cameras to go on. The solver and the trainer themselves (third_party/splatjs) run in the worker.

/** `draft` is what spike S4 measured (72 frames: camera solve 45 s, 8,000 iterations 26 s on an RTX 5060); `high` trains longer for a cleaner splat. */
export const TRAIN_PRESETS = {
  draft: { maxIters: 8000 },
  high: { maxIters: 30000 },
} as const;
export type TrainPreset = keyof typeof TRAIN_PRESETS;

export interface StageEvent {
  stage: string;
  done: number;
  total: number;
}

// Share of the whole run each phase takes, from the S4 timings; only used to move one bar. The camera solve emits stages
// of its own (matching, bundle adjustment...): any name that is not one of the others counts as part of the solve.
const DECODE = 0.08, SOLVE = 0.38, SEED = 0.02;
const TRAIN = 1 - DECODE - SOLVE - SEED;

const unit = (done: number, total: number) => (Number.isFinite(done) && Number.isFinite(total) && total > 0 ? Math.min(1, Math.max(0, done / total)) : 0);

/** 0..1 for the whole run, from the latest stage event. */
export function overallTrainProgress(e: StageEvent): number {
  const f = unit(e.done, e.total);
  switch (e.stage) {
    case "decode":
      return DECODE * f;
    case "solved":
      return DECODE + SOLVE;
    case "seed":
      return DECODE + SOLVE + SEED * f;
    case "train":
      return DECODE + SOLVE + SEED + TRAIN * f;
    default:
      return DECODE + SOLVE * f * 0.999; // never reaches `solved` by itself
  }
}

/** Fraction of the frames that must have found their camera (spike S4's bar). */
const GOOD_SHARE = 0.9;
/** Under this many cameras there is no ring of views to train on. */
const MIN_CAMERAS = 8;

export type PoseVerdict = "ok" | "few_poses" | "no_poses";

/** `no_poses` ends the run; `few_poses` is told to the user (the frames that failed are left out) and the run goes on. */
export function judgePoses(registered: number, total: number): PoseVerdict {
  if (!Number.isInteger(registered) || !Number.isInteger(total) || registered < MIN_CAMERAS || registered > total) return "no_poses";
  return registered / total >= GOOD_SHARE ? "ok" : "few_poses";
}
