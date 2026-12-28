// What the UI calls: one AI worker for the page, created on first use.
import { AiClient, type AiProgress, type AiResult, type AiWorkerLike } from "./client";
import type { BackgroundChoice, ModelId } from "./models";
import type { StyleOutput, StyleRequest } from "../style/run-model";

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
export const prefetchModel = (model: ModelId, opts: AiRunOptions = {}): Promise<AiResult<{ mode: "gpu" | "cpu" }>> =>
  ai().run("prefetch", { model }, opts);

/** One square crop with its selection removed (see src/inpaint). */
export const inpaintPatch = (rgba: Uint8ClampedArray, selection: Uint8Array, side: number, opts: AiRunOptions = {}): Promise<AiResult<{ rgba: Uint8ClampedArray }>> =>
  ai().run("inpaint", { rgba, selection, side }, opts);

/** One model of the Style tab over a picture (see src/style). */
export const styleModel = (req: StyleRequest, opts: AiRunOptions = {}): Promise<AiResult<StyleOutput>> => ai().run("style", req, opts);

/** Frees the model's memory (ends the worker). */
export const releaseAi = (): void => client?.dispose();
