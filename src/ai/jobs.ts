// The two AI jobs, with every dependency injected (decode, resize, model run, wasm helpers) so the logic is tested
// without a browser or a model. Errors are fixed codes: `ai_too_large`, `ai_failed`, `aborted`; whatever the model
// runner throws (`model_unavailable`, `model_corrupt`, ...) passes through unchanged.
import { AI_MAX_OUTPUT_PIXELS, type BackgroundModel, type UpscaleModel } from "./models";
import { maskToBytes, normalizeToTensor, tensorToRgba, tileToTensor, type TileSpec } from "./preprocess";

export interface WasmApi {
  applyMask(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, mask: Uint8Array, maskW: number, maskH: number, feather: number): Uint8Array;
  tilePlan(width: number, height: number, tile: number, overlap: number): TileSpec[];
  Stitcher: new (width: number, height: number, srcScale: number, dstScale: number) => { add(rgba: Uint8Array, tile: TileSpec): void; finish(): Uint8Array };
  convertRgba(rgba: Uint8Array, width: number, height: number, options: { target: string }): Uint8Array;
}

export interface Decoded {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface JobDeps {
  wasm: WasmApi;
  /** `maxPixels`: the picture is refused (`ai_too_large`) from its size, before its pixels are read into memory. */
  decode(file: Blob, maxPixels: number): Promise<Decoded>;
  /** Smooth resize of RGBA8 pixels (the browser's canvas in the worker). */
  resize(rgba: Uint8ClampedArray, width: number, height: number, targetWidth: number, targetHeight: number): Uint8ClampedArray;
  runModel(id: string, data: Float32Array, dims: number[]): Promise<{ data: Float32Array; dims: number[] }>;
  onProgress?(fraction: number): void;
  signal?: AbortSignal;
}

export interface JobResult {
  png: Uint8Array;
  width: number;
  height: number;
}

const fail = (code: "ai_too_large" | "ai_failed" | "aborted") => new Error(code);
const bytesOf = (a: Uint8ClampedArray) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

function checkNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw fail("aborted");
}

/** The picture with everything but the subject made transparent (`feather` = soft edge in pixels, 0 = hard). */
export async function removeBackground(deps: JobDeps, file: Blob, model: Pick<BackgroundModel, "id" | "size" | "mean" | "std" | "post">, feather: number): Promise<JobResult> {
  checkNotAborted(deps.signal);
  const img = await deps.decode(file, AI_MAX_OUTPUT_PIXELS);
  if (img.width * img.height > AI_MAX_OUTPUT_PIXELS) throw fail("ai_too_large");
  deps.onProgress?.(0.1);

  const small = deps.resize(img.rgba, img.width, img.height, model.size, model.size);
  const input = normalizeToTensor(small, model.size, model.size, model.mean, model.std);
  checkNotAborted(deps.signal);
  const out = await deps.runModel(model.id, input, [1, 3, model.size, model.size]);
  if (out.data.length !== model.size * model.size) throw fail("ai_failed");
  deps.onProgress?.(0.9);

  const mask = maskToBytes(out.data, model.post);
  const cut = deps.wasm.applyMask(bytesOf(img.rgba), img.width, img.height, mask, model.size, model.size, feather);
  const png = deps.wasm.convertRgba(cut, img.width, img.height, { target: "png" });
  deps.onProgress?.(1);
  return { png, width: img.width, height: img.height };
}

/** The picture `factor` (2 or 4) times larger, tile by tile, with the 4x model (a 2x request is averaged down). */
export async function upscale(deps: JobDeps, file: Blob, model: Pick<UpscaleModel, "id" | "scale" | "tile" | "overlap">, factor: 2 | 4): Promise<JobResult> {
  checkNotAborted(deps.signal);
  const img = await deps.decode(file, Math.floor(AI_MAX_OUTPUT_PIXELS / (factor * factor)));
  const outW = img.width * factor;
  const outH = img.height * factor;
  if (outW * outH > AI_MAX_OUTPUT_PIXELS) throw fail("ai_too_large"); // before any tile is run
  const tiles = deps.wasm.tilePlan(img.width, img.height, model.tile, model.overlap);
  const stitcher = new deps.wasm.Stitcher(outW, outH, model.scale, factor);

  for (const [i, tile] of tiles.entries()) {
    checkNotAborted(deps.signal);
    const { data, width, height } = tileToTensor(img.rgba, img.width, tile);
    const out = await deps.runModel(model.id, data, [1, 3, height, width]);
    const ow = width * model.scale;
    const oh = height * model.scale;
    if (out.data.length !== 3 * ow * oh) throw fail("ai_failed");
    stitcher.add(tensorToRgba(out.data, ow, oh), tile);
    deps.onProgress?.(((i + 1) / tiles.length) * 0.95);
  }
  let result = stitcher.finish();

  // the model sees RGB only: transparency comes back from the original alpha plane, upsampled
  let transparent = false;
  const alpha = new Uint8Array(img.width * img.height);
  for (let i = 0; i < alpha.length; i++) {
    const a = img.rgba[i * 4 + 3]!;
    alpha[i] = a;
    if (a < 255) transparent = true;
  }
  if (transparent) result = deps.wasm.applyMask(result, outW, outH, alpha, img.width, img.height, 0);

  const png = deps.wasm.convertRgba(result, outW, outH, { target: "png" });
  deps.onProgress?.(1);
  return { png, width: outW, height: outH };
}
