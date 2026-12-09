export interface ThumbRequest {
  id: number;
  file: File;
  /** CSS pixel size of the box the thumbnail is shown in. */
  size: number;
}

export type ThumbResponse = { id: number; ok: true; blob: Blob; width: number; height: number } | { id: number; ok: false };

export type ThumbResult = { ok: true; url: string; width: number; height: number } | { ok: false };

export interface ThumbWorkerLike {
  postMessage(msg: ThumbRequest): void;
  terminate(): void;
  onmessage: ((e: { data: ThumbResponse }) => void) | null;
  onerror: (() => void) | null;
}

interface Job {
  id: number;
  file: File;
  size: number;
  resolve: (r: ThumbResult) => void;
  /** Settled for the caller already (cancelled or timed out); a late answer is dropped. */
  settled: boolean;
}

const FAIL: ThumbResult = { ok: false };
export const THUMB_TIMEOUT_MS = 15_000;

/** Base time plus one second per started 2 MiB of input (big files decode slowly), at most 60 s. */
export function thumbTimeout(baseMs: number, bytes: number): number {
  return Math.min(60_000, baseMs + Math.ceil(bytes / (2 * 1024 * 1024)) * 1000);
}

/** One worker, one job at a time, FIFO. Object URLs are created only for results somebody still waits for. */
export class ThumbClient {
  private worker: ThumbWorkerLike | null = null;
  private readonly queue: Job[] = [];
  private active: Job | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private nextId = 0;

  constructor(
    private readonly makeWorker: () => ThumbWorkerLike,
    private readonly timeoutMs = THUMB_TIMEOUT_MS,
  ) {}

  request(file: File, size: number): Promise<ThumbResult> {
    return new Promise((resolve) => {
      this.queue.push({ id: ++this.nextId, file, size, resolve, settled: false });
      this.pump();
    });
  }

  /** Drops the job for `file`: queued jobs never run, a running one is ignored when it answers. */
  cancel(file: File): void {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const job = this.queue[i]!;
      if (job.file !== file) continue;
      this.queue.splice(i, 1);
      job.settled = true;
      job.resolve(FAIL);
    }
    if (this.active?.file === file && !this.active.settled) {
      // Nobody wants this decode any more: stop it instead of making the rest of the queue wait.
      this.restart();
    }
  }

  private pump(): void {
    if (this.active) return;
    const job = this.queue.shift();
    if (!job) return;
    let worker: ThumbWorkerLike;
    try {
      worker = this.worker ?? this.createWorker();
    } catch {
      job.settled = true;
      job.resolve(FAIL);
      this.pump();
      return;
    }
    this.active = job;
    this.timer = setTimeout(() => this.restart(), thumbTimeout(this.timeoutMs, job.file.size));
    worker.postMessage({ id: job.id, file: job.file, size: job.size });
  }

  private createWorker(): ThumbWorkerLike {
    const w = this.makeWorker();
    w.onmessage = (e) => this.onAnswer(e.data);
    w.onerror = () => this.restart();
    this.worker = w;
    return w;
  }

  private onAnswer(res: ThumbResponse): void {
    const job = this.active;
    if (!job || job.id !== res.id) return;
    this.finish();
    if (!job.settled) {
      job.settled = true;
      job.resolve(res.ok ? { ok: true, url: URL.createObjectURL(res.blob), width: res.width, height: res.height } : FAIL);
    }
    this.pump();
  }

  /** Timeout or worker error: fail the running job, throw the worker away, go on with the queue. */
  private restart(): void {
    const job = this.active;
    this.worker?.terminate();
    this.worker = null;
    this.finish();
    if (job && !job.settled) {
      job.settled = true;
      job.resolve(FAIL);
    }
    this.pump();
  }

  private finish(): void {
    clearTimeout(this.timer);
    this.active = null;
  }
}

let shared: ThumbClient | null = null;
function client(): ThumbClient {
  return (shared ??= new ThumbClient(() => new Worker(new URL("./thumb.worker.ts", import.meta.url), { type: "module" }) as unknown as ThumbWorkerLike));
}

export const requestThumb = (file: File, size: number): Promise<ThumbResult> => client().request(file, size);
export const cancelThumb = (file: File): void => client().cancel(file);
