/// <reference lib="webworker" />
// AI jobs off the main thread: load (and verify) a model, run it through ONNX Runtime, and hand the result back as a
// PNG. The logic lives in jobs.ts and @workspaces/shared/ml (tested without a browser); this file only wires the
// browser pieces: decoding, resizing, the self-hosted runtime and the wasm package. Cancelling is the page
// terminating this worker.
import init, * as wasm from "../../vendor/wasm/image_forge_wasm.js";
import { withGpuLock } from "@workspaces/shared/ml";
import { MAX_FILE_BYTES } from "../state";
import type { AiRequest, AiResponse } from "./client";
import { withModelLock } from "./modelLock";
import { allowOwnOriginWorkerUrls } from "../forge/avif-threads";
import { browserDeps, isHtmlResponse, loadModel } from "@workspaces/shared/ml";
import { fillPatch } from "../inpaint/model";
import { MAX_SIDE, MIN_SIDE } from "../inpaint/crop";
import { pickCache, runsOnCpu } from "./route";
import { removeBackground, upscale, type Decoded, type JobDeps } from "./jobs";
import { backgroundModelFor, cleanFeather, INPAINT_MODEL, isKnownModelId, STYLE_MODELS, UPSCALE_MODEL } from "./models";
import { runStyle, type StyleRequest } from "../style/run-model";
import { chooseRuntime, detectRuntimeEnv, ortUrl, type Runtime } from "@workspaces/shared/ml";
import { SessionCache, type OrtLike } from "@workspaces/shared/ml";

const KNOWN = new Set(["ai_too_large", "ai_failed", "ai_assets_missing", "aborted", "model_unavailable", "model_corrupt", "too_large", "too_many_pixels", "corrupt"]);
/** Only fixed codes leave this worker; anything else is `ai_failed` (never echo text from a library). */
const codeOf = (e: unknown): string => (e instanceof Error && KNOWN.has(e.message) ? e.message : "ai_failed");

const post = (m: AiResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

let ready: Promise<unknown> | null = null;
let runtime: Runtime | null = null;
let sessions: SessionCache | null = null;
/** The same runtime on the CPU only, for the model WebGPU gets wrong. */
let cpuSessions: SessionCache | null = null;
let report: (loaded: number, total: number, cached: boolean) => void = () => undefined;

async function session(): Promise<{ main: SessionCache; cpu: SessionCache }> {
  if (sessions && cpuSessions) return { main: sessions, cpu: cpuSessions };
  // ONNX Runtime starts its own threads from same-origin script URLs: allow exactly those under Trusted Types
  allowOwnOriginWorkerUrls(self as unknown as Parameters<typeof allowOwnOriginWorkerUrls>[0], self.location.origin);
  runtime = chooseRuntime(detectRuntimeEnv(self as never));
  if (import.meta.env.DEV) {
    // `pnpm dev` does not serve /ort (only a build does): the dev server answers with the app's HTML, which would
    // otherwise surface as a module syntax error. Say what is missing instead.
    const probe = await fetch(ortUrl(runtime.bundle), { method: "HEAD" }).catch(() => null);
    if (probe && isHtmlResponse(probe.headers.get("content-type"))) throw new Error("ai_assets_missing");
  }
  const ort = (await import(/* @vite-ignore */ ortUrl(runtime.bundle))) as unknown as OrtLike;
  const deps = browserDeps();
  const load = (id: string) => withModelLock(navigator.locks, () => loadModel(id, deps, { onProgress: ({ loaded, total, cached }) => report(loaded, total, cached) }));
  const large = ["isnet-general-use", "u2netp", INPAINT_MODEL.id, STYLE_MODELS.painter.id];
  const small = [STYLE_MODELS.linePen.id, STYLE_MODELS.lineSketch.id, STYLE_MODELS.lineContour.id, STYLE_MODELS.portrait.id];
  sessions = new SessionCache(ort, runtime, load, [large, small], {}, {
    [INPAINT_MODEL.id]: { extra: { session: { disable_quant_qdq: "1" } } },
  });
  cpuSessions = new SessionCache(ort, { ...runtime, providers: ["wasm"] }, load);
  return { main: sessions, cpu: cpuSessions };
}

async function decode(file: Blob, maxPixels: number): Promise<Decoded> {
  if (file.size > MAX_FILE_BYTES) throw new Error("too_large");
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 50_000_000) throw new Error("too_many_pixels");
    // refused from its size alone: a photo that would give an oversized result never reaches getImageData
    if (bitmap.width * bitmap.height > maxPixels) throw new Error("ai_too_large");
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("corrupt");
    ctx.drawImage(bitmap, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return { rgba: data, width, height };
  } finally {
    bitmap.close();
  }
}

function resize(rgba: Uint8ClampedArray, w: number, h: number, tw: number, th: number): Uint8ClampedArray {
  const src = new OffscreenCanvas(w, h);
  src.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
  const dst = new OffscreenCanvas(tw, th);
  const ctx = dst.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, tw, th);
  return ctx.getImageData(0, 0, tw, th).data;
}

self.onmessage = async (e: MessageEvent<AiRequest>) => {
  const { id, op, payload } = e.data;
  try {
    ready ??= init();
    await ready;
  } catch {
    ready = null;
    post({ id, type: "error", code: "worker_crashed" });
    return;
  }
  try {
    const both = await session();
    const onCpu = runsOnCpu(op, payload);
    const cache = await pickCache(onCpu, both.main, both.cpu);
    report = (loaded, total, cached) => post({ id, type: "progress", phase: "download", loaded, total, cached });
    // A job on the GPU waits for its turn (ADR-0015): another tab, or 3D Capture, may be using the card. Work on the
    // CPU (the wasm fallback) takes no lock.
    await withGpuLock({ locks: navigator.locks, gpu: runtime?.mode === "gpu" && !onCpu, onWaiting: () => post({ id, type: "progress", phase: "waiting" }) }, async () => {
      const deps: JobDeps = {
        wasm: wasm as unknown as JobDeps["wasm"],
        decode,
        resize,
        runModel: (model, data, dims) => cache.run(model, data, dims).then((t) => ({ data: t.data, dims: [...t.dims] })),
        onProgress: (fraction) => post({ id, type: "progress", phase: "run", fraction }),
      };
      const p = payload as { file?: unknown; feather?: unknown; factor?: unknown; model?: unknown; choice?: unknown; rgba?: unknown; selection?: unknown; side?: unknown };
      if (op === "inpaint") {
        const { rgba, selection, side } = p;
        const sized = typeof side === "number" && Number.isInteger(side) && side >= MIN_SIDE && side <= MAX_SIDE;
        if (!sized || !(rgba instanceof Uint8ClampedArray) || !(selection instanceof Uint8Array) || rgba.length !== side * side * 4 || selection.length !== side * side) throw new Error("ai_failed");
        const painted = await fillPatch(
          {
            resize,
            run: ([image, mask]) => cache.runMany(INPAINT_MODEL.id, { image: image!, mask: mask! }).then((t) => t.data),
          },
          rgba,
          selection,
          side,
        );
        post({ id, type: "done", value: { rgba: painted } }, [painted.buffer as ArrayBuffer]);
        return;
      }
      if (op === "style") {
        const styled = await runStyle(
          {
            resize,
            run: (model, feeds) => cache.runMany(model, feeds).then((t) => t.data),
            runCpu: (model, feeds) => cache.runMany(model, feeds).then((t) => t.data),
          },
          payload as StyleRequest,
        );
        const data = styled.data.slice(); // the runtime may still own its buffer
        post({ id, type: "done", value: { ...styled, data } }, [data.buffer as ArrayBuffer]);
        return;
      }
      if ((op === "removeBackground" || op === "upscale") && !(p.file instanceof Blob)) throw new Error("ai_failed");
      const file = p.file as Blob;
      let result;
      if (op === "removeBackground") result = await removeBackground(deps, file, backgroundModelFor(p.choice), cleanFeather(p.feather));
      else if (op === "upscale") {
        if (p.factor !== 2 && p.factor !== 4) throw new Error("ai_failed");
        result = await upscale(deps, file, UPSCALE_MODEL, p.factor);
      } else if (op === "prefetch") {
        if (!isKnownModelId(p.model)) throw new Error("ai_failed");
        // download, verify, build the session: the first job then starts at once
        await cache.warm(p.model);
        post({ id, type: "done", value: { mode: onCpu ? "cpu" : runtime?.mode } });
        return;
      } else throw new Error("ai_failed");
      post({ id, type: "done", value: { png: result.png, width: result.width, height: result.height, mode: runtime?.mode } }, [result.png.buffer as ArrayBuffer]);
    });
  } catch (err) {
    post({ id, type: "error", code: codeOf(err) });
  }
};
