// The page's side of Fast 3D: one worker per run. Whatever the outcome, the worker is ended afterwards: that is what
// gives the GPU memory (the models, the buffers) back to the page, and it is also how a run is cancelled.
import type { Fast3dStats } from "./fast3d";
import type { GpuTraceSummary } from "./gpuTrace";
import type { Fast3dRequest, Fast3dResponse, ProgressStage } from "./protocol";

export interface Fast3dWorkerLike {
  onmessage: ((e: { data: Fast3dResponse }) => void) | null;
  onerror: (() => void) | null;
  postMessage(msg: Fast3dRequest): void;
  terminate(): void;
}
export type Fast3dOutcome = { ok: true; glb: Uint8Array; preview: Blob; stats: Fast3dStats; gpu?: GpuTraceSummary } | { ok: false; code: string };
export interface Fast3dProgress {
  stage: ProgressStage;
  fraction: number;
  cached?: boolean;
}
export interface RunOptions {
  gridSize: number;
  /** Ask the worker to time its GPU submits. */
  trace?: boolean;
  onProgress?: (p: Fast3dProgress) => void;
  signal?: AbortSignal;
  /** The run is given up on when the worker says nothing for this long (a slow download keeps reporting; a hang does not). */
  stallMs?: number;
  /** ...and in any case after this long. */
  totalMs?: number;
}

export const STALL_MS = 90_000;
export const TOTAL_MS = 600_000;
let nextId = 1;

export function runFast3d(create: () => Fast3dWorkerLike, file: Blob, opts: RunOptions): Promise<Fast3dOutcome> {
  if (opts.signal?.aborted) return Promise.resolve({ ok: false, code: "aborted" });
  let worker: Fast3dWorkerLike;
  try {
    worker = create();
  } catch {
    return Promise.resolve({ ok: false, code: "worker_crashed" });
  }
  const id = nextId++;
  return new Promise<Fast3dOutcome>((resolve) => {
    let finished = false;
    let stall: ReturnType<typeof setTimeout> | undefined;
    let total: ReturnType<typeof setTimeout> | undefined;
    const finish = (r: Fast3dOutcome) => {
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
      stall = setTimeout(() => finish({ ok: false, code: "worker_timeout" }), opts.stallMs ?? STALL_MS);
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    total = setTimeout(() => finish({ ok: false, code: "worker_timeout" }), opts.totalMs ?? TOTAL_MS);
    arm();
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.id !== id || finished) return;
      if (m.type === "progress") {
        arm();
        opts.onProgress?.({ stage: m.stage, fraction: m.fraction, cached: m.cached });
      } else if (m.type === "done") finish({ ok: true, glb: m.glb, preview: m.preview, stats: m.stats, gpu: m.gpu });
      else finish({ ok: false, code: m.code });
    };
    worker.onerror = () => finish({ ok: false, code: "worker_crashed" });
    worker.postMessage({ id, file, gridSize: opts.gridSize, ...(opts.trace ? { trace: true } : {}) });
  });
}
