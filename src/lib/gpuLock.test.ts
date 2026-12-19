import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GPU_LOCK, withGpuLock, type LockManagerLike } from "./gpuLock";

/** A tiny Web Locks: exclusive, first come first served. */
function fakeLocks() {
  const log: string[] = [];
  let tail: Promise<unknown> = Promise.resolve();
  const locks: LockManagerLike = {
    request(name, opts, cb) {
      log.push(`request ${name} ${opts.mode}`);
      const run = tail.then(() => cb());
      tail = run.then(
        () => undefined,
        () => undefined,
      );
      return run as never;
    },
  };
  return { locks, log };
}
const gate = () => {
  let open!: () => void;
  const p = new Promise<void>((r) => (open = r));
  return { p, open };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("withGpuLock", () => {
  it("uses the shared lock name, exclusively, and runs the work inside it", async () => {
    const { locks, log } = fakeLocks();
    const r = await withGpuLock({ locks, gpu: true, onWaiting: () => undefined }, async () => "result");
    expect(r).toBe("result");
    expect(GPU_LOCK).toBe("gpu-heavy");
    expect(log).toEqual(["request gpu-heavy exclusive"]);
  });

  it("does not take the lock when the job does not use the GPU", async () => {
    const { locks, log } = fakeLocks();
    expect(await withGpuLock({ locks, gpu: false, onWaiting: () => undefined }, async () => 7)).toBe(7);
    expect(log).toEqual([]);
  });

  it("just runs where the browser has no Web Locks", async () => {
    expect(await withGpuLock({ locks: undefined, gpu: true, onWaiting: () => undefined }, async () => 3)).toBe(3);
  });

  it("makes a second job wait until the first has finished", async () => {
    const { locks } = fakeLocks();
    const g = gate();
    const order: string[] = [];
    const first = withGpuLock({ locks, gpu: true, onWaiting: () => undefined }, async () => {
      order.push("a start");
      await g.p;
      order.push("a end");
    });
    const second = withGpuLock({ locks, gpu: true, onWaiting: () => undefined }, async () => void order.push("b"));
    await vi.advanceTimersByTimeAsync(10);
    expect(order).toEqual(["a start"]);
    g.open();
    await Promise.all([first, second]);
    expect(order).toEqual(["a start", "a end", "b"]);
  });

  it("says it is still waiting at once and every 5 s while queued, and stops when it gets the lock", async () => {
    const { locks } = fakeLocks();
    const g = gate();
    const waiting = vi.fn();
    const first = withGpuLock({ locks, gpu: true, onWaiting: () => undefined }, () => g.p);
    const second = withGpuLock({ locks, gpu: true, onWaiting: waiting }, async () => undefined);
    expect(waiting).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(waiting).toHaveBeenCalledTimes(3);
    g.open();
    await Promise.all([first, second]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(waiting).toHaveBeenCalledTimes(3); // silent once the lock was granted
  });

  it("gives the lock back when the work throws, and passes the error on", async () => {
    const { locks } = fakeLocks();
    await expect(withGpuLock({ locks, gpu: true, onWaiting: () => undefined }, async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(await withGpuLock({ locks, gpu: true, onWaiting: () => undefined }, async () => "next")).toBe("next");
  });

  it("stops the heartbeat if the lock request itself fails", async () => {
    const waiting = vi.fn();
    const locks: LockManagerLike = { request: () => Promise.reject(new Error("denied")) };
    await expect(withGpuLock({ locks, gpu: true, onWaiting: waiting }, async () => 1)).rejects.toThrow("denied");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(waiting).toHaveBeenCalledTimes(1);
  });
});
