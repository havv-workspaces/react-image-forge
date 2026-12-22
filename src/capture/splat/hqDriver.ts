// The page's side of the GPU session: the `HqDriver` the job runs against, over one worker. The worker is made on the
// first request and asked to `open` first (that waits for the shared GPU lock and holds it); it is ended when the job is
// finished, cancelled, restarted after a lost GPU, or gives up. Errors carry the worker's fixed code in `.code`.
import type { HqDriver } from "../jobs/hqJob";
import { TRAIN_PRESETS, type TrainPreset } from "./trainPlan";
import type { HqRequest, HqResponse, HqValue, TrainFrame } from "./trainProtocol";

export interface HqWorkerLike {
  onmessage: ((e: { data: HqResponse }) => void) | null;
  onerror: (() => void) | null;
  postMessage(msg: HqRequest): void;
  terminate(): void;
}
export interface HqDriverOptions {
  signal?: AbortSignal;
  /** Called each time the worker says another job holds the GPU. */
  onWaiting?: () => void;
  /** Called with every progress report of a request (stage name, iterations, splats), besides the fraction. */
  onDetail?: (d: { stage: string; iter?: number; splats?: number }) => void;
  /** Given up on when the worker says nothing for this long (the camera solve is quiet for a while: generous). */
  stallMs?: number;
}
export const HQ_STALL_MS = 180_000;

const coded = (code: string) => Object.assign(new Error(code), { code });
type Pending = { resolve: (v: HqValue) => void; reject: (e: Error) => void; onProgress?: (fraction: number) => void };

export function createHqDriver(create: () => HqWorkerLike, opts: HqDriverOptions): HqDriver & { dispose(): void } {
  let worker: HqWorkerLike | null = null;
  let opened = false;
  let nextId = 1;
  let aborted = !!opts.signal?.aborted;
  let stall: ReturnType<typeof setTimeout> | undefined;
  const pending = new Map<number, Pending>();

  const failAll = (code: string) => {
    for (const p of [...pending.values()]) p.reject(coded(code));
    pending.clear();
  };
  const endWorker = () => {
    clearTimeout(stall);
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    }
    worker = null;
    opened = false;
  };
  const arm = () => {
    clearTimeout(stall);
    if (pending.size === 0) return;
    stall = setTimeout(() => {
      failAll("worker_timeout");
      endWorker();
    }, opts.stallMs ?? HQ_STALL_MS);
  };
  const abort = () => {
    aborted = true;
    failAll("aborted");
    endWorker();
  };
  opts.signal?.addEventListener("abort", abort, { once: true });

  const send = <T extends HqValue["op"]>(req: DistributiveOmitId<HqRequest>, onProgress?: (f: number) => void): Promise<Extract<HqValue, { op: T }>> => {
    if (aborted) return Promise.reject(coded("aborted"));
    if (!worker) {
      try {
        worker = create();
      } catch {
        return Promise.reject(coded("worker_crashed"));
      }
      worker.onmessage = (e) => {
        const m = e.data;
        const p = pending.get(m.id);
        if (!p) return;
        arm();
        if (m.type === "progress") {
          if (m.stage === "waiting") opts.onWaiting?.();
          else {
            opts.onDetail?.({ stage: m.stage, iter: m.iter, splats: m.splats });
            p.onProgress?.(m.fraction);
          }
        } else {
          pending.delete(m.id);
          arm();
          if (m.type === "done") p.resolve(m.value);
          else p.reject(coded(m.code));
        }
      };
      worker.onerror = () => {
        failAll("worker_crashed");
        endWorker();
      };
    }
    const id = nextId++;
    return new Promise<Extract<HqValue, { op: T }>>((resolve, reject) => {
      pending.set(id, { resolve: resolve as (v: HqValue) => void, reject, onProgress });
      arm();
      worker!.postMessage({ ...req, id } as HqRequest);
    });
  };

  const request = async <T extends HqValue["op"]>(req: DistributiveOmitId<HqRequest>, onProgress?: (f: number) => void) => {
    if (!opened) {
      await send<"open">({ op: "open" });
      opened = true;
    }
    return send<T>(req, onProgress);
  };

  return {
    async load(frames: TrainFrame[], onProgress) {
      await request<"load">({ op: "load", frames }, onProgress);
    },
    async solve(onProgress) {
      const v = await request<"solve">({ op: "solve" }, onProgress);
      return { recon: v.recon, registered: v.registered, total: v.total, coverage: v.coverage };
    },
    async useRecon(recon) {
      await request<"useRecon">({ op: "useRecon", recon });
    },
    async train(preset: TrainPreset, onProgress) {
      const v = await request<"train">({ op: "train", maxIters: TRAIN_PRESETS[preset].maxIters }, onProgress);
      return v.ply;
    },
    async restart() {
      failAll("worker_crashed");
      endWorker();
    },
    dispose() {
      opts.signal?.removeEventListener("abort", abort);
      failAll("aborted");
      endWorker();
    },
  };
}

type DistributiveOmitId<T> = T extends unknown ? Omit<T, "id"> : never;
