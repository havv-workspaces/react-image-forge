/// <reference lib="webworker" />
// Fast 3D off the main thread: the browser's parts of the pipeline in fast3d.ts. One run per worker; the page ends the
// worker afterwards (and to cancel), which frees every model and GPU buffer at once. Only fixed codes leave here.
import { browserDeps, isHtmlResponse, loadModel, type LoadOptions } from "../ai/cache";
import { BACKGROUND_MODELS } from "../ai/models";
import { chooseRuntime, detectRuntimeEnv, ortUrl } from "../ai/ort-runtime";
import { maskToBytes, normalizeToTensor } from "../ai/preprocess";
import { SessionCache, type OrtLike, type SessionLike } from "../ai/session";
import { allowOwnOriginWorkerUrls } from "../forge/avif-threads";
import { MAX_FILE_BYTES } from "../state";
import { makeFast3d, type Fast3dDeps, type Photo } from "./fast3d";
import { traceSubmits, type QueueLike } from "./gpuTrace";
import { resizeMask, tightenMask } from "./mask";
import type { Fast3dRequest, Fast3dResponse } from "./protocol";
import { runGrid, type DecoderSession } from "./triposrGpu";

const KNOWN = new Set(["aborted", "no_webgpu", "no_subject", "empty_mesh", "gpu_lost", "model_unavailable", "model_corrupt", "ai_assets_missing", "too_large", "too_many_pixels", "unsupported"]);
const codeOf = (e: unknown): string => (e instanceof Error && KNOWN.has(e.message) ? e.message : "ai_failed");
const post = (m: Fast3dResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/** The longest side the photo is decoded at: after the crop to the subject it still has far more than the 512 pixels needed. */
const MAX_PHOTO_SIDE = 1536;
const EXTERNAL_DATA_NAME = "triplane_q8.onnx.data";

interface OrtFull extends OrtLike {
  env: OrtLike["env"] & { webgpu: { device: Promise<GPUDevice> | GPUDevice } };
  Tensor: OrtLike["Tensor"] & { fromGpuBuffer(buffer: GPUBuffer, options: { dataType: "float32"; dims: readonly number[] }): unknown };
  InferenceSession: { create(bytes: Uint8Array, options: Record<string, unknown>): Promise<TripoSession> };
}
/** The 3D model's sessions are the same shape as the background model's (outputs carry data and dims). */
type TripoSession = SessionLike & DecoderSession;

async function decode(file: Blob): Promise<Photo> {
  if (file.size > MAX_FILE_BYTES) throw new Error("too_large");
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("unsupported");
  }
  try {
    if (bmp.width * bmp.height > 50_000_000) throw new Error("too_many_pixels");
    const s = Math.min(1, MAX_PHOTO_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
    const ctx = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("unsupported");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, w, h);
    return { rgba: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
  } finally {
    bmp.close();
  }
}

function resizeRgba(rgba: Uint8ClampedArray, w: number, h: number, tw: number, th: number): Uint8ClampedArray {
  const src = new OffscreenCanvas(w, h);
  src.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
  const dst = new OffscreenCanvas(tw, th);
  const ctx = dst.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, tw, th);
  return ctx.getImageData(0, 0, tw, th).data;
}

async function run(req: Fast3dRequest): Promise<void> {
  allowOwnOriginWorkerUrls(self as unknown as Parameters<typeof allowOwnOriginWorkerUrls>[0], self.location.origin);
  // diagnostics only: patch GPUQueue before onnxruntime creates its device so every submit is timed
  let step = "setup";
  const trace = req.trace && typeof GPUQueue !== "undefined" ? traceSubmits(GPUQueue.prototype as unknown as QueueLike, { tag: () => step, measure: (start, end) => performance.measure("oc:gpu-submit", { start, end }) }) : null;
  const runtime = chooseRuntime(detectRuntimeEnv(self as never));
  if (runtime.mode !== "gpu") throw new Error("no_webgpu");
  if (import.meta.env.DEV) {
    // `pnpm dev` serves neither /ort nor /models (a build does): say what is missing instead of a module syntax error
    const probe = await fetch(ortUrl(runtime.bundle), { method: "HEAD" }).catch(() => null);
    if (probe && isHtmlResponse(probe.headers.get("content-type"))) throw new Error("ai_assets_missing");
  }
  const ort = (await import(/* @vite-ignore */ ortUrl(runtime.bundle))) as unknown as OrtFull;
  ort.env.wasm.wasmPaths = "/ort/";
  ort.env.wasm.numThreads = runtime.threads;

  const deps = browserDeps();
  const load = (id: string) => {
    const opts: LoadOptions = { onProgress: ({ loaded, total, cached }) => post({ id: req.id, type: "progress", stage: "download", fraction: total > 0 ? loaded / total : 0, cached }) };
    return loadModel(id, deps, opts);
  };
  const background = new SessionCache(ort, runtime, load, []);
  const bg = BACKGROUND_MODELS.quality;
  let lost = false;

  const pipeline: Fast3dDeps = {
    decode,
    async cutout(photo) {
      const small = resizeRgba(photo.rgba, photo.width, photo.height, bg.size, bg.size);
      const out = await background.run(bg.id, normalizeToTensor(small, bg.size, bg.size, bg.mean, bg.std), [1, 3, bg.size, bg.size]);
      if (out.data.length !== bg.size * bg.size) throw new Error("ai_failed");
      return tightenMask(resizeMask(maskToBytes(out.data, bg.post), bg.size, bg.size, photo.width, photo.height));
    },
    releaseBackground: () => background.dispose(),
    async triplane(tensor) {
      // the weights are an ONNX external-data file: the graph names it, the bytes are handed over here
      const [graph, weights] = await Promise.all([load("triposr-triplane"), load("triposr-triplane-data")]);
      const session = await ort.InferenceSession.create(new Uint8Array(graph), {
        executionProviders: ["webgpu"],
        externalData: [{ path: EXTERNAL_DATA_NAME, data: new Uint8Array(weights) }],
        graphOptimizationLevel: "all",
      });
      try {
        const out = await session.run({ [session.inputNames[0]!]: new ort.Tensor("float32", tensor, [1, 3, 512, 512]) });
        const t = out[session.outputNames[0]!];
        if (!t || t.data.length !== 3 * 40 * 64 * 64) throw new Error("ai_failed");
        return new Float32Array(t.data);
      } finally {
        await session.release().catch(() => undefined); // 461 MB of weights off the GPU before the grid starts
      }
    },
    async grid(triplane, n, onProgress) {
      const decoder = await ort.InferenceSession.create(new Uint8Array(await load("triposr-decoder")), { executionProviders: ["webgpu"], graphOptimizationLevel: "all" });
      try {
        const device = await ort.env.webgpu.device;
        void device.lost.then(() => (lost = true));
        return await runGrid({ device, fromGpuBuffer: (b, o) => ort.Tensor.fromGpuBuffer(b, o), decoder, triplane, isLost: () => lost, onProgress }, n);
      } finally {
        await decoder.release().catch(() => undefined);
      }
    },
    onStage: (stage, fraction) => {
      step = stage;
      post({ id: req.id, type: "progress", stage, fraction });
    },
  };

  try {
    const r = await makeFast3d(req.file, pipeline, { gridSize: req.gridSize });
    const canvas = new OffscreenCanvas(512, 512);
    canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(r.preview), 512, 512), 0, 0);
    const preview = await canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
    post({ id: req.id, type: "done", glb: r.glb, preview, stats: r.stats, gpu: await trace?.summary() }, [r.glb.buffer as ArrayBuffer]);
  } finally {
    trace?.stop();
    await background.dispose().catch(() => undefined);
  }
}

self.onmessage = (e: MessageEvent<Fast3dRequest>) => {
  const req = e.data;
  // One heavy GPU job at a time on this origin (ADR-0015): wait for the lock rather than fight another tab for the card
  // The page treats silence as a hang, so say "still waiting" while another tab holds the GPU.
  const beat = () => post({ id: req.id, type: "progress", stage: "waiting", fraction: 0 });
  beat();
  const heartbeat = setInterval(beat, 5000);
  const locked = navigator.locks
    ? navigator.locks.request("gpu-heavy", { mode: "exclusive" }, () => {
        clearInterval(heartbeat);
        return run(req);
      })
    : (clearInterval(heartbeat), run(req));
  locked.catch((err: unknown) => {
    clearInterval(heartbeat);
    post({ id: req.id, type: "error", code: codeOf(err) });
  });
};
