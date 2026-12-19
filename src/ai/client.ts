// The page's side of the AI worker: one worker kept alive between jobs (its model session stays loaded), one job
// at a time (a model is heavy), a watchdog per job, and cancellation by terminating the worker (the next job starts
// a new one and reloads the model from Cache Storage).

export interface AiRequest {
  id: number;
  op: string;
  payload: unknown;
}
export type AiResponse =
  | { id: number; type: "progress"; phase: "download"; loaded: number; total: number; cached: boolean }
  | { id: number; type: "progress"; phase: "run"; fraction: number }
  /** The job is queued behind another GPU job (here or in another tab): a sign of life, not progress. */
  | { id: number; type: "progress"; phase: "waiting" }
  | { id: number; type: "done"; value: unknown }
  | { id: number; type: "error"; code: string };

export type AiProgress = { phase: "download"; loaded: number; total: number; cached: boolean } | { phase: "run"; fraction: number };
export type AiResult<T> = { ok: true; value: T } | { ok: false; code: string };

export interface AiWorkerLike {
  onmessage: ((e: { data: AiResponse }) => void) | null;
  onerror: (() => void) | null;
  postMessage(msg: AiRequest, transfer?: Transferable[]): void;
  terminate(): void;
}

export interface RunOptions {
  onProgress?: (p: AiProgress) => void;
  signal?: AbortSignal;
}

/** The longest one AI job may take (the job watchdog limit of the conversion pool). */
export const AI_JOB_TIMEOUT_MS = 300_000;

export class AiClient {
  private worker: AiWorkerLike | null = null;
  private nextId = 1;
  /** The job that is running or queued last; null when idle (then a new job starts at once). */
  private tail: Promise<unknown> | null = null;

  constructor(
    private create: () => AiWorkerLike,
    private timeoutMs = AI_JOB_TIMEOUT_MS,
  ) {}

  /** Ends the running job (it answers `aborted`) and the worker with it. */
  private abortRunning: (() => void) | null = null;

  run<T>(op: string, payload: unknown, opts: RunOptions = {}): Promise<AiResult<T>> {
    const queued = this.tail !== null;
    const turn: Promise<AiResult<T>> = this.tail ? this.tail.then(() => this.runOne<T>(op, payload, opts)) : this.runOne<T>(op, payload, opts);
    const mine = turn.then(
      () => undefined,
      () => undefined,
    );
    this.tail = mine;
    void mine.then(() => {
      if (this.tail === mine) this.tail = null;
    });
    if (!queued || !opts.signal) return turn;
    // a cancelled job that is still waiting answers at once; its turn then ends immediately (the signal is checked)
    const signal = opts.signal;
    const cancelled = new Promise<AiResult<T>>((resolve) => signal.addEventListener("abort", () => resolve({ ok: false, code: "aborted" }), { once: true }));
    return Promise.race([turn, cancelled]);
  }

  private runOne<T>(op: string, payload: unknown, opts: RunOptions): Promise<AiResult<T>> {
    if (opts.signal?.aborted) return Promise.resolve({ ok: false, code: "aborted" });
    let worker: AiWorkerLike;
    try {
      worker = this.worker ??= this.create();
    } catch {
      this.worker = null;
      return Promise.resolve({ ok: false, code: "worker_crashed" });
    }
    const id = this.nextId++;
    return new Promise<AiResult<T>>((resolve) => {
      let finished = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (r: AiResult<T>, dropWorker: boolean) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        opts.signal?.removeEventListener("abort", onAbort);
        if (this.abortRunning === abort) this.abortRunning = null;
        if (dropWorker) {
          worker.onmessage = null;
          worker.onerror = null;
          worker.terminate();
          if (this.worker === worker) this.worker = null;
        }
        resolve(r);
      };
      const abort = () => finish({ ok: false, code: "aborted" }, true);
      const onAbort = abort;
      this.abortRunning = abort;
      opts.signal?.addEventListener("abort", onAbort, { once: true });
      // The watchdog restarts whenever the worker reports progress: a slow first download is not a hang, silence is.
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => finish({ ok: false, code: "worker_timeout" }, true), this.timeoutMs);
      };
      arm();
      worker.onmessage = (e) => {
        const m = e.data;
        if (m.id !== id) return; // an answer for a job that was given up on
        if (m.type === "progress") {
          arm();
          if (m.phase === "waiting") return;
          opts.onProgress?.(m.phase === "download" ? { phase: "download", loaded: m.loaded, total: m.total, cached: m.cached === true } : { phase: "run", fraction: m.fraction });
        } else if (m.type === "done") finish({ ok: true, value: m.value as T }, false);
        else finish({ ok: false, code: m.code }, false);
      };
      worker.onerror = () => finish({ ok: false, code: "worker_crashed" }, true);
      worker.postMessage({ id, op, payload });
    });
  }

  /** Ends the worker and with it the loaded model (memory back to the page). */
  dispose(): void {
    if (this.abortRunning) this.abortRunning(); // answers the running job and terminates its worker
    this.worker?.terminate();
    this.worker = null;
  }
}
