// What the code needs to know about each pinned model (the rest, URL and hash, lives in models.lock and the manifest).
// models.test.ts keeps this in step with models.lock.
export interface BackgroundModel {
  id: "isnet-general-use";
  /** Download size in bytes and licence, shown before the first use. */
  bytes: number;
  license: string;
  size: number;
  mean: [number, number, number];
  std: [number, number, number];
  post: "min-max" | "sigmoid";
}
export interface UpscaleModel {
  id: "realesr-general-x4v3";
  bytes: number;
  license: string;
  scale: 4;
  tile: number;
  overlap: number;
}

export const BACKGROUND_MODEL: BackgroundModel = { id: "isnet-general-use", bytes: 178_648_008, license: "Apache-2.0", size: 1024, mean: [0.5, 0.5, 0.5], std: [1, 1, 1], post: "min-max" };
export const UPSCALE_MODEL: UpscaleModel = { id: "realesr-general-x4v3", bytes: 4_867_416, license: "BSD-3-Clause", scale: 4, tile: 256, overlap: 16 };

/** Largest output of an AI job, in pixels (a 4x result of a 1 MP photo). */
export const AI_MAX_OUTPUT_PIXELS = 16_000_000;
