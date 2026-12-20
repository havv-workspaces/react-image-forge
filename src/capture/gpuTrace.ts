// Diagnostic: how long does each GPU submit keep the card busy? ADR-0015 caps a submit at 100 ms (Windows resets a
// GPU that is stuck for ~2 s, and a long submit also stalls every other tab's graphics). The numbers here come from
// the queue's own completion promise, so they are measured on the real device and include onnxruntime's submits.
// It costs one promise per submit, so the worker runs it only when the page asks (`trace` in the request).

export const SUBMIT_LIMIT_MS = 100;

export interface BusyEvent {
  submitAt: number;
  doneAt: number;
  tag?: string;
}
export interface GpuTraceSummary {
  submits: number;
  maxMs: number;
  /** Submits that kept the GPU busy for more than `limitMs`. */
  overLimit: number;
  limitMs: number;
  /** Per pipeline step, when the trace was given a tag. */
  byTag?: Record<string, { submits: number; maxMs: number; overLimit: number }>;
}

/**
 * Events in submit order. The queue runs submits one after another, so a submit's own busy time starts when it was
 * sent or when the previous one finished, whichever is later (a submit queued behind another does not pay for the wait).
 */
export function busyDurations(events: BusyEvent[]): number[] {
  let prevDone = -Infinity;
  return events.map((e) => {
    const d = Math.max(0, e.doneAt - Math.max(e.submitAt, prevDone));
    prevDone = e.doneAt;
    return d;
  });
}

export function summarize(durations: number[], limitMs = SUBMIT_LIMIT_MS): GpuTraceSummary {
  let maxMs = 0;
  let overLimit = 0;
  for (const d of durations) {
    if (d > maxMs) maxMs = d;
    if (d > limitMs) overLimit++;
  }
  return { submits: durations.length, maxMs: Math.round(maxMs * 10) / 10, overLimit, limitMs };
}

/** The part of `GPUQueue` that is used (a plain object works for tests). */
export interface QueueLike {
  submit(...args: never[]): unknown;
  onSubmittedWorkDone(): Promise<unknown>;
}
export interface TraceOptions {
  now?: () => number;
  /** Called per submit with the start of its busy time and its end (feeds `performance.measure`). */
  measure?: (start: number, end: number) => void;
  /** Names the step a submit belongs to (read when it is sent). */
  tag?: () => string;
}

/** Wraps `queue.submit` (use `GPUQueue.prototype` to cover every device, onnxruntime's too). `stop` undoes it. */
export function traceSubmits(queue: QueueLike, opts: TraceOptions = {}): { summary(): Promise<GpuTraceSummary>; stop(): void } {
  const now = opts.now ?? (() => performance.now());
  const original = queue.submit;
  const events: (BusyEvent | undefined)[] = [];
  const pending: Promise<unknown>[] = [];
  queue.submit = function (this: QueueLike, ...args: never[]) {
    const index = events.length;
    events.push(undefined);
    const submitAt = now();
    const tag = opts.tag?.();
    const result = (original as (...a: never[]) => unknown).apply(this, args);
    pending.push(
      queue.onSubmittedWorkDone.call(this).then(
        () => {
          events[index] = { submitAt, doneAt: now(), tag };
        },
        () => undefined, // a lost device ends the run elsewhere
      ),
    );
    return result;
  } as QueueLike["submit"];
  return {
    async summary() {
      await Promise.all(pending);
      const done = events.filter((e): e is BusyEvent => e !== undefined);
      const durations = busyDurations(done);
      if (opts.measure) {
        let prevDone = -Infinity;
        for (const e of done) {
          opts.measure(Math.max(e.submitAt, prevDone), e.doneAt);
          prevDone = e.doneAt;
        }
      }
      const total = summarize(durations);
      if (!opts.tag) return total;
      const byTag: NonNullable<GpuTraceSummary["byTag"]> = {};
      done.forEach((e, i) => {
        const part = (byTag[e.tag ?? "?"] ??= { submits: 0, maxMs: 0, overLimit: 0 });
        part.submits++;
        part.maxMs = Math.max(part.maxMs, Math.round(durations[i]! * 10) / 10);
        if (durations[i]! > SUBMIT_LIMIT_MS) part.overLimit++;
      });
      return { ...total, byTag };
    },
    stop() {
      queue.submit = original;
    },
  };
}
