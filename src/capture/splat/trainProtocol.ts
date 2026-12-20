import type { StageEvent, TrainPreset } from "./trainPlan";

export interface TrainFrame {
  name: string;
  /** The whole frame (JPEG): the camera solve needs the background too. */
  jpeg: Blob;
  /** The cut-out mask (PNG), used for training only. */
  mask: Blob;
}
export interface TrainRequest {
  id: number;
  preset: TrainPreset;
  frames: TrainFrame[];
}
export interface TrainStats {
  frames: number;
  registered: number;
  splats: number;
  iterations: number;
  poses: "ok" | "few_poses";
  /** Seconds spent per phase. */
  seconds: { decode: number; solve: number; seed: number; train: number; export: number };
}
/** `waiting`: another job holds the GPU. `stage`: the run's own stage; `fraction`: how far the whole run is. */
export type TrainResponse =
  | { id: number; type: "progress"; stage: StageEvent["stage"] | "waiting"; fraction: number; iter?: number; splats?: number }
  | { id: number; type: "done"; ply: Uint8Array; stats: TrainStats }
  | { id: number; type: "error"; code: string };
