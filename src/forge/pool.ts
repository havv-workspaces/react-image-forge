import type { ConvertOptions, ConvertResult, PoolHealth, WorkerRequest, WorkerResponse } from "./types";

import { DEFAULT_TIMEOUT_MS } from "./timeouts";
const DEFAULT_RECYCLE_BYTES = 8 * 1024 * 1024;
const MAX_REPLACE_FAILURES = 3;
const IDLE_BACKOFF_MS = 250;

export function defaultPoolSize(): number {
  const hc = typeof navigator !== "undefined" ? navigator.hardwareConcurrency : undefined;
  return Math.max(1, Math.min((hc || 2) - 1, 4));
}

interface Job {
  id: number;
  file: ArrayBuffer | null;
  opts: ConvertOptions | null;
  size: number;
  timeoutMs: number | undefined;
  resolve: (r: ConvertResult) => void;
}

interface Slot {
  worker: Worker | null;
  job: Job | null;
  timer: ReturnType<typeof setTimeout> | null;
  dead: boolean;
  /** Consecutive failures (crash/error/oom/failed spawn); reset by any healthy reply. */
  failures: number;
  /** Healthy replies ever received; a slot with some is not killed by a timeout. */
  successes: number;
  respawn: ReturnType<typeof setTimeout> | null;
  off: (() => void) | null;
}

const fail = (code: "worker_crashed" | "worker_timeout" | "worker_oom"): ConvertResult => ({ ok: false, code });

export class ForgePool {
  private readonly slots: Slot[] = [];
  private readonly queue: Job[] = [];
  private readonly timeoutMs: number;
  private readonly recycleAfterBytes: number;
  private nextId = 1;
  private replaced = 0;
  private closed = false;

  constructor(
    size: number,
    private readonly makeWorker: () => Worker = () =>
      new Worker(new URL("./forge.worker.ts", import.meta.url), { type: "module" }),
    limits: { timeoutMs?: number; recycleAfterBytes?: number } = {},
  ) {
    this.timeoutMs = limits.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.recycleAfterBytes = limits.recycleAfterBytes ?? DEFAULT_RECYCLE_BYTES;
    for (let i = 0; i < Math.max(1, size); i++) {
      const slot: Slot = { worker: null, job: null, timer: null, dead: false, failures: 0, successes: 0, respawn: null, off: null };
      this.slots.push(slot);
      this.spawn(slot);
    }
  }

  convert(file: ArrayBuffer, opts: ConvertOptions, extra?: { timeoutMs?: number }): Promise<ConvertResult> {
    if (this.closed || this.allDead()) return Promise.resolve(fail("worker_crashed"));
    return new Promise((resolve) => {
      this.queue.push({ id: this.nextId++, file, opts, size: file.byteLength, timeoutMs: extra?.timeoutMs, resolve });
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
      if (slot.respawn !== null) clearTimeout(slot.respawn);
      slot.respawn = null;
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
    // Failure rule: a timeout only counts toward `dead` while the slot has never produced a
    // healthy reply, so one legitimately slow file cannot kill a healthy slot.
    slot.timer = setTimeout(
      () => this.settle(slot, job.id, fail("worker_timeout"), true, slot.successes === 0),
      job.timeoutMs ?? this.timeoutMs,
    );
    try {
      slot.worker!.postMessage(msg, [file]);
    } catch {
      this.settle(slot, job.id, fail("worker_crashed"), true);
    }
  }

  /** Resolves the slot's current job (if `id` still matches), optionally replacing the worker. */
  private settle(slot: Slot, id: number, result: ConvertResult, replace: boolean, counts = true): void {
    if (!slot.job || slot.job.id !== id) return;
    const job = this.release(slot);
    if (replace) {
      this.kill(slot);
      this.replaced++;
      if (counts) slot.failures++;
      if (!this.closed) this.restart(slot);
    } else {
      slot.failures = 0;
      slot.successes++;
      if (job!.size >= this.recycleAfterBytes && !this.closed) {
        // wasm linear memory never shrinks: swap the worker after a big job (not a failure).
        // The slot is idle here and the fresh worker is set synchronously, so pump() below uses it.
        this.kill(slot);
        this.replaced++;
        this.spawn(slot);
      }
    }
    job!.resolve(result);
    if (this.closed) return;
    if (this.allDead()) this.drainQueue();
    else this.pump();
  }

  private restart(slot: Slot): void {
    if (slot.failures >= MAX_REPLACE_FAILURES) slot.dead = true;
    else this.spawn(slot);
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
        slot.failures++;
        if (slot.failures >= MAX_REPLACE_FAILURES) break;
        continue;
      }
      const onMessage = (e: MessageEvent<WorkerResponse>) => {
        if (slot.worker !== worker || !e.data) return; // zombie worker
        const { id, result } = e.data;
        const bad = !result.ok && (result.code === "worker_oom" || result.code === "worker_crashed" || result.code === "avif_unavailable");
        // a failed AVIF download says nothing about the worker's health: it is replaced (a failed dynamic import is
        // cached per worker) but does not count towards the slot's three-strikes limit
        this.settle(slot, id, result, bad, !(!result.ok && result.code === "avif_unavailable"));
      };
      const onFail = () => {
        if (slot.worker !== worker) return;
        if (slot.job) this.settle(slot, slot.job.id, fail("worker_crashed"), true);
        else {
          // Idle worker died (e.g. script failed to load): back off, give up after 3.
          this.kill(slot);
          this.replaced++;
          slot.failures++;
          if (slot.failures >= MAX_REPLACE_FAILURES) {
            slot.dead = true;
            if (this.allDead()) this.drainQueue();
          } else if (!this.closed) {
            slot.respawn = setTimeout(() => {
              slot.respawn = null;
              if (!this.closed) {
                this.spawn(slot);
                if (this.allDead()) this.drainQueue();
                else this.pump();
              }
            }, IDLE_BACKOFF_MS * slot.failures);
          }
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
