import type { MaskStats } from "./maskSelect";

export interface MasksRequest {
  id: number;
  /** The frames (JPEG), in order. */
  frames: Blob[];
}
/** `download`: the model is being fetched (or read from the browser's storage when `cached`); `waiting`: another job holds the GPU; `masks`: `fraction` of the frames are done. */
export type MasksStage = "download" | "waiting" | "masks";
export type MasksResponse =
  | { id: number; type: "progress"; stage: MasksStage; fraction: number; cached?: boolean }
  /** One frame is done. `mask` (a grey PNG the size of the frame) is only sent when the frame is worth training on. */
  | { id: number; type: "mask"; index: number; stats: MaskStats; mask?: Blob }
  | { id: number; type: "done"; ms: number }
  | { id: number; type: "error"; code: string };
