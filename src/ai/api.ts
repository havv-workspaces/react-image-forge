// What the UI calls: one AI worker for the page, created on first use.
import { AiClient, type AiProgress, type AiResult, type AiWorkerLike } from "./client";
import type { BackgroundChoice } from "./models";

export interface AiOutput {
  png: Uint8Array;
  width: number;
  height: number;
  /** "gpu" (WebGPU) or "cpu" (the slower wasm fallback). */
  mode: "gpu" | "cpu";
}

let client: AiClient | null = null;
const ai = () => (client ??= new AiClient(() => new Worker(new URL("./ai.worker.ts", import.meta.url), { type: "module" }) as unknown as AiWorkerLike));

export interface AiRunOptions {
  signal?: AbortSignal;
  onProgress?: (p: AiProgress) => void;
}

/** The picture with the background made transparent (PNG). `feather` is the soft edge in pixels. */
export const removeBackgroundOf = (file: Blob, opts: AiRunOptions & { feather?: number; choice?: BackgroundChoice } = {}): Promise<AiResult<AiOutput>> =>
  ai().run("removeBackground", { file, feather: opts.feather, choice: opts.choice }, opts);

/** The picture two or four times larger (PNG). */
export const upscaleOf = (file: Blob, factor: 2 | 4, opts: AiRunOptions = {}): Promise<AiResult<AiOutput>> => ai().run("upscale", { file, factor }, opts);

/** Downloads and verifies a model without running it, so the UI can show the progress first. */
export const prefetchModel = (model: "isnet-general-use" | "u2netp" | "realesr-general-x4v3", opts: AiRunOptions = {}): Promise<AiResult<{ mode: "gpu" | "cpu" }>> =>
  ai().run("prefetch", { model }, opts);

/** Frees the model's memory (ends the worker). */
export const releaseAi = (): void => client?.dispose();
