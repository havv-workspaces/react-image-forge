import type { ConvertOptions, ConvertResult, PoolHealth, WorkerRequest, WorkerResponse } from "./types";

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_REPLACE_FAILURES = 3;

export function defaultPoolSize(): number {
  const hc = typeof navigator !== "undefined" ? navigator.hardwareConcurrency : undefined;
  return Math.max(1, Math.min((hc || 2) - 1, 4));
}

interface Job {
  id: number;
  file: ArrayBuffer | null;
  opts: ConvertOptions | null;
  resolve: (r: ConvertResult) => void;
}

interface Slot {
  worker: Worker | null;
  job: Job | null;
  timer: ReturnType<typeof setTimeout> | null;
  dead: boolean;
  off: (() => void) | null;
}

const fail = (code: "worker_crashed" | "worker_timeout" | "worker_oom"): ConvertResult => ({ ok: false, code });

export class ForgePool {
  private readonly slots: Slot[] = [];
  private readonly queue: Job[] = [];
  private readonly timeoutMs: number;
  private nextId = 1;
  private replaced = 0;
  private closed = false;

  constructor(
    size: number,
    private readonly makeWorker: () => Worker = () =>
      new Worker(new URL("./forge.worker.ts", import.meta.url), { type: "module" }),
    limits: { timeoutMs: number } = { timeoutMs: DEFAULT_TIMEOUT_MS },
  ) {
    this.timeoutMs = limits.timeoutMs;
    for (let i = 0; i < Math.max(1, size); i++) {
      const slot: Slot = { worker: null, job: null, timer: null, dead: false, off: null };
      this.slots.push(slot);
      this.spawn(slot);
    }
  }

  convert(file: ArrayBuffer, opts: ConvertOptions): Promise<ConvertResult> {
    if (this.closed || this.allDead()) return Promise.resolve(fail("worker_crashed"));
    return new Promise((resolve) => {
      this.queue.push({ id: this.nextId++, file, opts, resolve });
      this.pump();
    });
  }

  /** Queued plus running jobs. */
  pending(): number {
    return this.queue.length + this.slots.filter((s) => s.job).length;
  }

  health(): PoolHealth {
    const dead = this.slots.filter((s) => s.dead).length;
    return {
      size: this.slots.length,
      alive: this.slots.length - dead,
      busy: this.slots.filter((s) => s.job).length,
      dead,
      replaced: this.replaced,
    };
  }

  /** Stops all workers; queued and running jobs resolve `worker_crashed`. */
  terminate(): void {
    this.closed = true;
    for (const slot of this.slots) {
      const job = this.release(slot);
      this.kill(slot);
      job?.resolve(fail("worker_crashed"));
    }
    this.drainQueue();
  }

  private allDead(): boolean {
    return this.slots.every((s) => s.dead);
  }

  private drainQueue(): void {
    for (const job of this.queue.splice(0)) {
      job.file = null;
      job.opts = null;
      job.resolve(fail("worker_crashed"));
    }
  }

  private pump(): void {
    for (const slot of this.slots) {
      if (!this.queue.length) return;
      if (slot.dead || slot.job || !slot.worker) continue;
      this.start(slot, this.queue.shift()!);
    }
  }

  private start(slot: Slot, job: Job): void {
    const file = job.file!;
    const msg: WorkerRequest = { id: job.id, file, opts: job.opts! };
    job.file = null; // do not retain the input after handing it over
    job.opts = null;
    slot.job = job;
    slot.timer = setTimeout(() => this.settle(slot, job.id, fail("worker_timeout"), true), this.timeoutMs);
    try {
      slot.worker!.postMessage(msg, [file]);
    } catch {
      this.settle(slot, job.id, fail("worker_crashed"), true);
    }
  }

  /** Resolves the slot's current job (if `id` still matches), optionally replacing the worker. */
  private settle(slot: Slot, id: number, result: ConvertResult, replace: boolean): void {
    if (!slot.job || slot.job.id !== id) return;
    const job = this.release(slot);
    if (replace) {
      this.kill(slot);
      this.replaced++;
      if (!this.closed) this.spawn(slot);
    }
    job!.resolve(result);
    if (this.closed) return;
    if (this.allDead()) this.drainQueue();
    else this.pump();
  }

  private release(slot: Slot): Job | null {
    if (slot.timer !== null) clearTimeout(slot.timer);
    slot.timer = null;
    const job = slot.job;
    slot.job = null;
    return job;
  }

  private kill(slot: Slot): void {
    slot.off?.();
    slot.off = null;
    slot.worker?.terminate();
    slot.worker = null;
  }

  private spawn(slot: Slot): void {
    for (let attempt = 0; attempt < MAX_REPLACE_FAILURES; attempt++) {
      let worker: Worker;
      try {
        worker = this.makeWorker();
      } catch {
        continue;
      }
      const onMessage = (e: MessageEvent<WorkerResponse>) => {
        if (slot.worker !== worker || !e.data) return; // zombie worker
        const { id, result } = e.data;
        const bad = !result.ok && (result.code === "worker_oom" || result.code === "worker_crashed");
        this.settle(slot, id, result, bad);
      };
      const onFail = () => {
        if (slot.worker !== worker) return;
        if (slot.job) this.settle(slot, slot.job.id, fail("worker_crashed"), true);
        else {
          this.kill(slot);
          this.replaced++;
          this.spawn(slot);
        }
      };
      worker.addEventListener("message", onMessage as EventListener);
      worker.addEventListener("error", onFail);
      worker.addEventListener("messageerror", onFail);
      slot.off = () => {
        worker.removeEventListener("message", onMessage as EventListener);
        worker.removeEventListener("error", onFail);
        worker.removeEventListener("messageerror", onFail);
      };
      slot.worker = worker;
      return;
    }
    slot.dead = true;
  }
}
