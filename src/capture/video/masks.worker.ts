/// <reference lib="webworker" />
// Batch background removal for the frames of a video (D17): the background model is loaded ONCE for the whole batch, under
// the shared `gpu-heavy` lock, and every frame gets a mask the size of the frame. The frames themselves are never touched
// (the pose search needs the whole picture); the masks are for training only. While the GPU works on one frame the next
// one is decoded and prepared on the CPU. One run per worker; the page ends the worker afterwards (and to cancel).
import { browserDeps, isHtmlResponse, loadModel } from "@workspaces/shared/ml";
import { BACKGROUND_MODELS } from "../../ai/models";
import { chooseRuntime, detectRuntimeEnv, ortUrl } from "@workspaces/shared/ml";
import { maskToBytes, normalizeToTensor } from "../../ai/preprocess";
import { SessionCache, type OrtLike } from "@workspaces/shared/ml";
import { allowOwnOriginWorkerUrls } from "../../forge/avif-threads";
import { withGpuLock } from "@workspaces/shared/ml";
import { MAX_FILE_BYTES } from "../../state";
import { resizeMask, tightenMask } from "../mask";
import { judgeMask, maskStats } from "./maskSelect";
import type { MasksRequest, MasksResponse } from "./masksProtocol";

const KNOWN = new Set(["aborted", "no_webgpu", "model_unavailable", "model_corrupt", "ai_assets_missing", "too_large", "too_many_pixels", "unsupported"]);
const codeOf = (e: unknown): string => (e instanceof Error && KNOWN.has(e.message) ? e.message : "ai_failed");
const post = (m: MasksResponse) => (self as unknown as Worker).postMessage(m);

interface Prepared {
  tensor: Float32Array;
  width: number;
  height: number;
}

/** Decodes a frame and squeezes it to the model's square input (the mask is stretched back afterwards). */
async function prepare(file: Blob, side: number, mean: readonly number[], std: readonly number[]): Promise<Prepared> {
  if (file.size > MAX_FILE_BYTES) throw new Error("too_large");
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error("unsupported");
  }
  try {
    if (bmp.width * bmp.height > 50_000_000) throw new Error("too_many_pixels");
    const ctx = new OffscreenCanvas(side, side).getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("unsupported");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, side, side);
    return { tensor: normalizeToTensor(ctx.getImageData(0, 0, side, side).data, side, side, mean, std), width: bmp.width, height: bmp.height };
  } finally {
    bmp.close();
  }
}

/** A grey picture of the mask, as a PNG. */
async function encodePng(mask: Uint8Array, w: number, h: number): Promise<Blob> {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i]!;
    rgba[i * 4] = v;
    rgba[i * 4 + 1] = v;
    rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext("2d")!.putImageData(new ImageData(rgba, w, h), 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

async function run(req: MasksRequest): Promise<void> {
  allowOwnOriginWorkerUrls(self as unknown as Parameters<typeof allowOwnOriginWorkerUrls>[0], self.location.origin);
  const runtime = chooseRuntime(detectRuntimeEnv(self as never));
  if (runtime.mode !== "gpu") throw new Error("no_webgpu");
  if (import.meta.env.DEV) {
    const probe = await fetch(ortUrl(runtime.bundle), { method: "HEAD" }).catch(() => null);
    if (probe && isHtmlResponse(probe.headers.get("content-type"))) throw new Error("ai_assets_missing");
  }
  const ort = (await import(/* @vite-ignore */ ortUrl(runtime.bundle))) as unknown as OrtLike;
  const deps = browserDeps();
  const bg = BACKGROUND_MODELS.quality;
  const sessions = new SessionCache(ort, runtime, (id) => loadModel(id, deps, { onProgress: ({ loaded, total, cached }) => post({ id: req.id, type: "progress", stage: "download", fraction: total > 0 ? loaded / total : 0, cached }) }), []);
  try {
    await sessions.warm(bg.id); // download, verify, build the session once for the whole batch
    const n = req.frames.length;
    const started = performance.now();
    const pending: Promise<void>[] = [];
    let next: Promise<Prepared> = prepare(req.frames[0]!, bg.size, bg.mean, bg.std);
    next.catch(() => undefined); // an error surfaces where it is awaited below, not as an unhandled rejection
    for (let i = 0; i < n; i++) {
      const cur = await next;
      if (i + 1 < n) {
        next = prepare(req.frames[i + 1]!, bg.size, bg.mean, bg.std); // the CPU works on the next frame while the GPU is busy with this one
        next.catch(() => undefined);
      }
      const out = await sessions.run(bg.id, cur.tensor, [1, 3, bg.size, bg.size]);
      if (out.data.length !== bg.size * bg.size) throw new Error("ai_failed");
      const small = tightenMask(maskToBytes(out.data, bg.post));
      const stats = maskStats(small, bg.size, bg.size);
      const index = i;
      if (judgeMask(stats) === "ok") {
        const full = resizeMask(small, bg.size, bg.size, cur.width, cur.height);
        pending.push(encodePng(full, cur.width, cur.height).then((mask) => post({ id: req.id, type: "mask", index, stats, mask })));
      } else post({ id: req.id, type: "mask", index, stats });
      post({ id: req.id, type: "progress", stage: "masks", fraction: (i + 1) / n });
    }
    await Promise.all(pending);
    post({ id: req.id, type: "done", ms: Math.round(performance.now() - started) });
  } finally {
    await sessions.dispose().catch(() => undefined);
  }
}

self.onmessage = (e: MessageEvent<MasksRequest>) => {
  const req = e.data;
  withGpuLock({ locks: navigator.locks, gpu: true, onWaiting: () => post({ id: req.id, type: "progress", stage: "waiting", fraction: 0 }) }, () => run(req)).catch((err: unknown) => {
    post({ id: req.id, type: "error", code: codeOf(err) });
  });
};
