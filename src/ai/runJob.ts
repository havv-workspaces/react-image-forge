// Runs one AI job: size check, model download, inference, result. The worker-facing calls are injected so the
// control flow (limits, errors, cancellation) is tested without a worker. It never throws: whatever goes wrong
// becomes a `fail` action, so one bad job can never hold up the queue behind it.
import { MAX_FILE_BYTES } from "../state";
import type { AiResult } from "./client";
import type { AiAction, AiJob } from "./jobsState";
import { BACKGROUND_MODELS, UPSCALE_MODEL, type BackgroundChoice } from "./models";
import { aiFileName, upscaleAllowed } from "./names";

export interface AiOutputLike {
  png: Uint8Array;
  width: number;
  height: number;
  mode: "gpu" | "cpu";
}
type Progress = { phase: "download"; loaded: number; total: number; cached: boolean } | { phase: "run"; fraction: number };
interface CallOpts {
  signal: AbortSignal;
  onProgress: (p: Progress) => void;
}

export interface RunApi {
  /** The picture's size, or null when it cannot be read. */
  imageSize(file: Blob): Promise<{ w: number; h: number } | null>;
  prefetch(model: string, opts: CallOpts): Promise<AiResult<{ mode: "gpu" | "cpu" }>>;
  removeBackground(file: Blob, opts: CallOpts & { choice?: BackgroundChoice }): Promise<AiResult<AiOutputLike>>;
  upscale(file: Blob, factor: 2 | 4, opts: CallOpts): Promise<AiResult<AiOutputLike>>;
  createUrl(blob: Blob): string;
  /** Called once a model is ready: ask the browser to keep its storage (a no-op when already granted). */
  persist?(): void;
}

export async function runAiJob(job: AiJob, ctx: { signal: AbortSignal; dispatch: (a: AiAction) => void; api: RunApi }): Promise<void> {
  const { signal, dispatch, api } = ctx;
  const fail = (code: string) => {
    if (!signal.aborted) dispatch({ type: "fail", id: job.id, code });
  };
  try {
    // the worker enforces the same limit, but the size check below decodes on the page: refuse an oversized file first
    if (job.file.size > MAX_FILE_BYTES) return fail("too_large");
    const factor = job.kind === "upscale2" ? 2 : job.kind === "upscale4" ? 4 : null;
    if (factor) {
      // refused from the picture's size, before any model is requested; a size that cannot be read fails closed
      const size = await api.imageSize(job.file);
      if (signal.aborted) return;
      if (!size) return fail("corrupt");
      if (!upscaleAllowed(size.w, size.h, factor)) return fail("ai_too_large");
    }
    const model = factor ? UPSCALE_MODEL : BACKGROUND_MODELS[job.choice ?? "quality"];
    const opts: CallOpts = {
      signal,
      onProgress: (p) => {
        if (signal.aborted) return; // a late event of a cancelled job
        dispatch(p.phase === "download" ? { type: "downloading", id: job.id, loaded: p.loaded, total: p.total, cached: p.cached } : { type: "progress", id: job.id, fraction: p.fraction });
      },
    };
    // the model is fetched and checked first: its progress is shown, and whether it runs on the GPU is known
    const warm = await api.prefetch(model.id, opts);
    if (signal.aborted) return;
    if (!warm.ok) return fail(warm.code);
    api.persist?.(); // cheap and a no-op once granted: also covers a model saved before this was asked
    dispatch({ type: "running", id: job.id, mode: warm.value.mode });
    const r = factor ? await api.upscale(job.file, factor, opts) : await api.removeBackground(job.file, { ...opts, choice: job.choice });
    if (signal.aborted) return;
    if (!r.ok) return fail(r.code);
    const blob = new Blob([r.value.png as BlobPart], { type: "image/png" });
    const url = api.createUrl(blob);
    dispatch({ type: "finish", id: job.id, result: { blob, url, name: aiFileName(job.file.name, job.kind), bytes: blob.size, width: r.value.width, height: r.value.height } });
  } catch {
    fail("ai_failed");
  }
}
