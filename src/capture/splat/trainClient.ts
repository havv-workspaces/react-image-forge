// The page's side of the high-quality build: one worker per run, ended whatever the outcome (that frees the GPU and is
// how a run is cancelled), like masksClient.ts.
import type { TrainPreset } from "./trainPlan";
import type { TrainFrame, TrainRequest, TrainResponse, TrainStats } from "./trainProtocol";

export interface TrainWorkerLike {
  onmessage: ((e: { data: TrainResponse }) => void) | null;
  onerror: (() => void) | null;
  postMessage(msg: TrainRequest): void;
  terminate(): void;
}
export type TrainOutcome = { ok: true; ply: Uint8Array; stats: TrainStats } | { ok: false; code: string };
export interface TrainProgress {
  stage: string;
  fraction: number;
  iter?: number;
  splats?: number;
}
export interface TrainRunOptions {
  onProgress?: (p: TrainProgress) => void;
  signal?: AbortSignal;
  /** Given up on when the worker says nothing for this long (the camera solve of a big set is quiet for a while, so this is generous). */
  stallMs?: number;
  totalMs?: number;
}

export const TRAIN_STALL_MS = 180_000;
export const TRAIN_TOTAL_MS = 45 * 60_000;
let nextId = 1;

export function runTrain(create: () => TrainWorkerLike, frames: TrainFrame[], preset: TrainPreset, opts: TrainRunOptions): Promise<TrainOutcome> {
  if (opts.signal?.aborted) return Promise.resolve({ ok: false, code: "aborted" });
  if (frames.length === 0) return Promise.resolve({ ok: false, code: "too_few_frames" });
  let worker: TrainWorkerLike;
  try {
    worker = create();
  } catch {
    return Promise.resolve({ ok: false, code: "worker_crashed" });
  }
  const id = nextId++;
  return new Promise<TrainOutcome>((resolve) => {
    let finished = false;
    let stall: ReturnType<typeof setTimeout> | undefined;
    let total: ReturnType<typeof setTimeout> | undefined;
    const finish = (r: TrainOutcome) => {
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
      stall = setTimeout(() => finish({ ok: false, code: "worker_timeout" }), opts.stallMs ?? TRAIN_STALL_MS);
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    total = setTimeout(() => finish({ ok: false, code: "worker_timeout" }), opts.totalMs ?? TRAIN_TOTAL_MS);
    arm();
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.id !== id || finished) return;
      arm();
      if (m.type === "progress") opts.onProgress?.({ stage: m.stage, fraction: m.fraction, iter: m.iter, splats: m.splats });
      else if (m.type === "done") finish({ ok: true, ply: m.ply, stats: m.stats });
      else finish({ ok: false, code: m.code });
    };
    worker.onerror = () => finish({ ok: false, code: "worker_crashed" });
    worker.postMessage({ id, preset, frames });
  });
}
