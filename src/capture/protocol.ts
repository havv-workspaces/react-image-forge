import type { Fast3dStats, Stage } from "./fast3d";
import type { GpuTraceSummary } from "./gpuTrace";

export interface Fast3dRequest {
  id: number;
  file: Blob;
  gridSize: number;
  /** Time every GPU submit and report the summary (diagnostics; see gpuTrace.ts). */
  trace?: boolean;
}
/** `download`: a model is being fetched (or read back from the browser's storage when `cached`); `waiting`: another tab holds the GPU. */
export type ProgressStage = Stage | "download" | "waiting";
export type Fast3dResponse =
  | { id: number; type: "progress"; stage: ProgressStage; fraction: number; cached?: boolean }
  | { id: number; type: "done"; glb: Uint8Array; preview: Blob; stats: Fast3dStats; gpu?: GpuTraceSummary }
  | { id: number; type: "error"; code: string };
