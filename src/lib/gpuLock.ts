// One heavy GPU job at a time on this origin (ADR-0015): Web Lock `gpu-heavy`, shared by the AI jobs of the converter
// and by 3D Capture, across tabs. A job that needs the card waits its turn instead of fighting another tab for it
// (two big models at once risk running out of video memory). The lock is held while the work runs and is let go when
// the work ends, fails, or the worker holding it is terminated (which is how a job is cancelled).

export const GPU_LOCK = "gpu-heavy";
export const WAIT_HEARTBEAT_MS = 5000;

/** The part of `LockManager` that is used. */
export interface LockManagerLike {
  request<T>(name: string, options: { mode: "exclusive" }, callback: () => Promise<T>): Promise<T>;
}

/**
 * Runs `fn` under the lock when `gpu` is true (and the browser has Web Locks); otherwise just runs it, so work on the
 * CPU is never held up behind a GPU job. `onWaiting` is called at once and every 5 s until the lock is granted: the
 * page treats a silent worker as hung, and the user should see that the job is queued behind another.
 */
export async function withGpuLock<T>(opts: { locks: LockManagerLike | undefined; gpu: boolean; onWaiting: () => void }, fn: () => Promise<T>): Promise<T> {
  if (!opts.gpu || !opts.locks) return fn();
  opts.onWaiting();
  const beat = setInterval(opts.onWaiting, WAIT_HEARTBEAT_MS);
  try {
    return await opts.locks.request(GPU_LOCK, { mode: "exclusive" }, () => {
      clearInterval(beat);
      return fn();
    });
  } finally {
    clearInterval(beat);
  }
}
