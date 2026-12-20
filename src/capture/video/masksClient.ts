// The page's side of the batch cut-out: one worker per run, ended whatever the outcome (that gives the model and the GPU
// memory back to the page, and it is also how a run is cancelled), like fast3dClient.ts.
import type { MaskStats } from "./maskSelect";
import type { MasksRequest, MasksResponse, MasksStage } from "./masksProtocol";

export interface MasksWorkerLike {
  onmessage: ((e: { data: MasksResponse }) => void) | null;
  onerror: (() => void) | null;
  postMessage(msg: MasksRequest): void;
  terminate(): void;
}
export interface FrameMask {
  stats: MaskStats;
  /** A grey PNG the size of the frame; only for frames worth training on. */
  mask?: Blob;
}
export type MasksOutcome = { ok: true; results: FrameMask[]; ms: number } | { ok: false; code: string };
export interface MasksProgress {
  stage: MasksStage;
  fraction: number;
  cached?: boolean;
}
export interface MasksRunOptions {
  onProgress?: (p: MasksProgress) => void;
  signal?: AbortSignal;
  /** The run is given up on when the worker says nothing for this long (a slow download keeps reporting; a hang does not). */
  stallMs?: number;
  totalMs?: number;
}

export const MASKS_STALL_MS = 90_000;
export const MASKS_TOTAL_MS = 1_200_000;
let nextId = 1;

export function runMasks(create: () => MasksWorkerLike, frames: Blob[], opts: MasksRunOptions): Promise<MasksOutcome> {
  if (opts.signal?.aborted) return Promise.resolve({ ok: false, code: "aborted" });
  if (frames.length === 0) return Promise.resolve({ ok: false, code: "ai_failed" });
  let worker: MasksWorkerLike;
  try {
    worker = create();
  } catch {
    return Promise.resolve({ ok: false, code: "worker_crashed" });
  }
  const id = nextId++;
  return new Promise<MasksOutcome>((resolve) => {
    const results: (FrameMask | undefined)[] = new Array(frames.length).fill(undefined);
    let finished = false;
    let stall: ReturnType<typeof setTimeout> | undefined;
    let total: ReturnType<typeof setTimeout> | undefined;
    const finish = (r: MasksOutcome) => {
      if (finished) return;
      finished = true;
      clearTimeout(stall);
      clearTimeout(total);
      opts.signal?.removeEventListener("abort", onAbort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      resolve(r);
    };
    const onAbort = () => finish({ ok: false, code: "aborted" });
    const arm = () => {
      clearTimeout(stall);
      stall = setTimeout(() => finish({ ok: false, code: "worker_timeout" }), opts.stallMs ?? MASKS_STALL_MS);
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    total = setTimeout(() => finish({ ok: false, code: "worker_timeout" }), opts.totalMs ?? MASKS_TOTAL_MS);
    arm();
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.id !== id || finished) return;
      arm();
      if (m.type === "progress") opts.onProgress?.({ stage: m.stage, fraction: m.fraction, cached: m.cached });
      else if (m.type === "mask") {
        if (Number.isInteger(m.index) && m.index >= 0 && m.index < frames.length) results[m.index] = { stats: m.stats, ...(m.mask ? { mask: m.mask } : {}) };
      } else if (m.type === "done") {
        const all = results.every((r): r is FrameMask => r !== undefined);
        finish(all ? { ok: true, results: results as FrameMask[], ms: m.ms } : { ok: false, code: "ai_failed" });
      } else finish({ ok: false, code: m.code });
    };
    worker.onerror = () => finish({ ok: false, code: "worker_crashed" });
    worker.postMessage({ id, frames });
  });
}
