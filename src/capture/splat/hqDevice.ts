// Can this device run the high-quality build, and about how long will it take? Shown before the build starts. Pure.
// Like capability.ts the thresholds are provisional: every number below was measured on ONE machine (RTX 5060, Edge on
// Windows). A weaker card is not measured; the estimate says "on a fast card" and the page says it can take several times longer.
import { MIB, type DeviceFacts } from "../capability";
import type { TrainPreset } from "./trainPlan";

export type HqLevel = "ready" | "limited" | "blocked";
export type HqReason = "no_webgpu" | "mobile" | "small_buffer" | "low_storage" | "not_isolated";
export interface HqVerdict {
  level: HqLevel;
  reasons: HqReason[];
  /** Seconds on a fast card (the measured one), rounded to 5. */
  estimateSeconds: number;
}

// Measured on the RTX 5060 (67-73 frames of a phone video): camera solve 44-54 s for 67-73 frames, training 29 s for 8,000
// steps (draft) and 160 s for 30,000 (the splat grows as it trains), reading the frames and exporting a few seconds.
const SOLVE_SECONDS_PER_FRAME = 0.75;
const OVERHEAD_SECONDS = 6;
const TRAIN_SECONDS: Record<TrainPreset, number> = { draft: 30, high: 165 };

/** The GPU has to hold the splat and the camera solve's feature sets in single buffers; 256 MiB / 128 MiB are the least that was ever asked for. */
const MIN_BUFFER = 256 * MIB;
const MIN_BINDING = 128 * MIB;
/** The saved steps of one build: the frames and masks, the camera solve and the splat, up to ~100 MB. */
const MIN_FREE_STORAGE = 300 * MIB;

export function estimateHqSeconds(frames: number, preset: TrainPreset): number {
  const n = Number.isFinite(frames) ? Math.max(0, frames) : 0;
  return Math.round((n * SOLVE_SECONDS_PER_FRAME + OVERHEAD_SECONDS + TRAIN_SECONDS[preset]) / 5) * 5;
}

export function assessHq(f: DeviceFacts, frames: number, preset: TrainPreset): HqVerdict {
  const estimateSeconds = estimateHqSeconds(frames, preset);
  if (!f.hasWebGpu) return { level: "blocked", reasons: ["no_webgpu"], estimateSeconds };
  if (f.isMobile) return { level: "blocked", reasons: ["mobile"], estimateSeconds };
  const reasons: HqReason[] = [];
  if (f.limits && (f.limits.maxBufferSize < MIN_BUFFER || f.limits.maxStorageBufferBindingSize < MIN_BINDING)) reasons.push("small_buffer");
  if (f.storage && f.storage.quota - f.storage.usage < MIN_FREE_STORAGE) reasons.push("low_storage");
  if (!f.crossOriginIsolated) reasons.push("not_isolated");
  return { level: reasons.length ? "limited" : "ready", reasons, estimateSeconds };
}
