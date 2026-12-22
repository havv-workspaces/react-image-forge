// One Web Lock per running job (`oc-job:<id>`), held for as long as the job runs: how a later page tells a job that is
// still running in another tab from one that was cut off (tab closed, crash), see engine.ts `recoverInterrupted`.
// Not the GPU lock: that one (`gpu-heavy`) is held by the worker that does the heavy work.

export interface JobLocksLike {
  request<T>(name: string, options: { mode: "exclusive"; ifAvailable?: boolean }, callback: (lock: unknown) => Promise<T>): Promise<T>;
  query(): Promise<{ held?: { name?: string }[] }>;
}

const lockName = (jobId: string) => `oc-job:${jobId}`;

/** Runs `fn` holding the job's lock. Throws `job_busy` if another tab already runs this job. Without Web Locks it just runs. */
export async function withJobLock<T>(locks: JobLocksLike | undefined, jobId: string, fn: () => Promise<T>): Promise<T> {
  if (!locks) return fn();
  return locks.request(lockName(jobId), { mode: "exclusive", ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error("job_busy");
    return fn();
  });
}

export async function jobIsHeld(locks: Pick<JobLocksLike, "query"> | undefined, jobId: string): Promise<boolean> {
  if (!locks) return false;
  const q = await locks.query();
  return (q.held ?? []).some((l) => l.name === lockName(jobId));
}
