// What the code needs to know about each pinned model (the rest, URL and hash, lives in models.lock and the manifest).
// models.test.ts keeps this in step with models.lock.
export interface BackgroundModel {
  id: "isnet-general-use" | "u2netp";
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

/** `quality` runs on the GPU (170 MB); `fast` is small enough for a phone or a CPU-only browser (4.4 MB, rougher edges). */
export type BackgroundChoice = "quality" | "fast";
export const BACKGROUND_MODELS: Record<BackgroundChoice, BackgroundModel> = {
  quality: { id: "isnet-general-use", bytes: 178_648_008, license: "Apache-2.0", size: 1024, mean: [0.5, 0.5, 0.5], std: [1, 1, 1], post: "min-max" },
  fast: { id: "u2netp", bytes: 4_574_861, license: "Apache-2.0", size: 320, mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225], post: "min-max" },
};

/** The model for the name the page sends; anything unknown means the quality model (never an arbitrary id). */
export function backgroundModelFor(choice: unknown): BackgroundModel {
  return choice === "fast" ? BACKGROUND_MODELS.fast : BACKGROUND_MODELS.quality;
}
export const UPSCALE_MODEL: UpscaleModel = { id: "realesr-general-x4v3", bytes: 4_867_416, license: "BSD-3-Clause", scale: 4, tile: 256, overlap: 16 };

/** Object removal; its contract is in src/inpaint/model.ts. */
export const INPAINT_MODEL = { id: "lama", bytes: 36_931_151, license: "Apache-2.0", size: 512 } as const;

/** The Style tab's models; their contracts are in src/style/run-model.ts. */
export const STYLE_MODELS = {
  linePen: { id: "line-pen", bytes: 8_602_686, license: "MIT" },
  lineSketch: { id: "line-sketch", bytes: 8_602_686, license: "MIT" },
  lineContour: { id: "line-contour", bytes: 8_602_686, license: "MIT" },
  portrait: { id: "portrait", bytes: 8_594_990, license: "MIT" },
  painter: { id: "painter", bytes: 12_521_756, license: "Apache-2.0" },
  colour: { id: "ddcolor-tiny", bytes: 135_444_402, license: "Apache-2.0" },
} as const;

/** Largest output of an AI job, in pixels (a 4x result of a 1 MP photo). */
export const AI_MAX_OUTPUT_PIXELS = 16_000_000;

const MODEL_IDS = ["isnet-general-use", "u2netp", "realesr-general-x4v3", "lama", "line-pen", "line-sketch", "line-contour", "portrait", "painter", "ddcolor-tiny"] as const;
export type ModelId = (typeof MODEL_IDS)[number];

/** Whether `value` is one of the pinned model ids. */
export const isKnownModelId = (value: unknown): value is ModelId => (MODEL_IDS as readonly unknown[]).includes(value);

/** The soft-edge radius from a worker message: an integer from 0 to 32, else the default 2. */
export function cleanFeather(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 32 ? value : 2;
}
