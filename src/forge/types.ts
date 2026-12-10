import type { Recipe } from "../editor/recipe";

export type ErrorCode =
  | "too_large"
  | "too_many_pixels"
  | "unknown_format"
  | "unsupported"
  | "corrupt"
  | "encode_failed"
  | "bad_options"
  | "avif_unavailable"
  | "worker_crashed"
  | "worker_timeout"
  | "worker_oom";

export interface ConvertOptions {
  target: string;
  quality: number;
  maxWidth?: number;
  maxHeight?: number;
  svgWidth?: number;
  /** Output size budget in bytes (jpeg/webp only; other targets ignore it). */
  targetBytes?: number;
  /** Non-destructive edits, applied by the converter after decoding and before resizing. */
  recipe?: Recipe;
}

export type ConvertNotice = "webp_lossless_fallback" | "first_frame_only" | "target_unreachable";

export type ConvertResult =
  | { ok: true; bytes: ArrayBuffer; mime: string; extension: string; notice?: ConvertNotice; srcFormat?: string }
  | { ok: false; code: ErrorCode };

export type Path = "wasm" | "webp_lossy" | "browser_decode";

/** Main thread -> worker. `file` is transferred. */
export interface WorkerRequest {
  id: number;
  file: ArrayBuffer;
  opts: ConvertOptions;
}

/** Worker -> main thread. `result.bytes` is transferred. */
export interface WorkerResponse {
  id: number;
  result: ConvertResult;
}

export interface PoolHealth {
  size: number;
  alive: number;
  busy: number;
  dead: number;
  replaced: number;
}
