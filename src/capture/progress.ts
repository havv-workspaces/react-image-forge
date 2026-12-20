import type { Key } from "../i18n";
import type { Stage } from "./fast3d";

export const STAGE_ORDER: readonly Stage[] = ["decode", "cutout", "triplane", "grid", "mesh"];
/** Rough share of the whole run each step takes (the grid and the mesh dominate); only used to move one bar. */
const WEIGHT: Record<Stage, number> = { decode: 0.03, cutout: 0.1, triplane: 0.15, grid: 0.5, mesh: 0.22 };

/** 0..1 for the whole run, from a step and how far through it the run is. */
export function overallProgress(stage: Stage, fraction: number): number {
  const f = Math.min(1, Math.max(0, fraction));
  let before = 0;
  for (const s of STAGE_ORDER) {
    if (s === stage) break;
    before += WEIGHT[s];
  }
  return before + WEIGHT[stage] * f;
}

const ERRORS = {
  no_webgpu: "capture.err.no_webgpu",
  no_subject: "capture.err.no_subject",
  empty_mesh: "capture.err.empty_mesh",
  gpu_lost: "capture.err.gpu_lost",
  model_unavailable: "capture.err.model_unavailable",
  model_corrupt: "capture.err.model_corrupt",
  ai_assets_missing: "capture.err.ai_assets_missing",
  too_large: "capture.err.too_large",
  too_many_pixels: "capture.err.too_large",
  unsupported: "capture.err.unsupported",
  worker_timeout: "capture.err.worker_timeout",
  worker_crashed: "capture.err.worker_crashed",
  no_poses: "capture.err.no_poses",
  too_few_frames: "capture.err.too_few_frames",
  job_busy: "capture.err.job_busy",
  frames_missing: "capture.err.hq_data",
  pack_corrupt: "capture.err.hq_data",
  pack_unsupported: "capture.err.hq_data",
  ai_failed: "capture.err.ai_failed",
} as const satisfies Record<string, Key>;

/** The message for how a run ended; a code that is not on the list gets the generic one, never the raw code. */
export function errorKey(code: string): Key {
  return (ERRORS as Record<string, Key>)[code] ?? "capture.err.ai_failed";
}
