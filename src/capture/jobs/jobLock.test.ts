import { describe, expect, it } from "vitest";
import { jobIsHeld, withJobLock, type JobLocksLike } from "./jobLock";

/** A tiny Web Locks: exclusive, with ifAvailable, and a query of what is held. */
function fakeLocks(): JobLocksLike & { held: Set<string> } {
  const held = new Set<string>();
  return {
    held,
    async request<T>(name: string, options: { mode: "exclusive"; ifAvailable?: boolean }, cb: (lock: unknown) => Promise<T>) {
      if (held.has(name)) {
        if (options.ifAvailable) return cb(null);
        throw new Error("would wait");
      }
      held.add(name);
      try {
        return await cb({ name });
      } finally {
        held.delete(name);
      }
    },
    async query() {
      return { held: [...held].map((name) => ({ name })) };
    },
  };
}

describe("withJobLock", () => {
  it("holds the job's lock while the work runs, and lets it go afterwards, also when the work fails", async () => {
    const locks = fakeLocks();
    await withJobLock(locks, "j1", async () => {
      expect(await jobIsHeld(locks, "j1")).toBe(true);
      expect(await jobIsHeld(locks, "j2")).toBe(false);
    });
    expect(await jobIsHeld(locks, "j1")).toBe(false);
    await expect(withJobLock(locks, "j1", async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(await jobIsHeld(locks, "j1")).toBe(false);
  });
  it("refuses to run the same job twice at once (another tab has it)", async () => {
    const locks = fakeLocks();
    let inner: unknown;
    await withJobLock(locks, "j1", async () => {
      inner = await withJobLock(locks, "j1", async () => "second").catch((e: Error) => e.message);
    });
    expect(inner).toBe("job_busy");
  });
  it("just runs the work where there are no Web Locks", async () => {
    expect(await withJobLock(undefined, "j1", async () => 5)).toBe(5);
    expect(await jobIsHeld(undefined, "j1")).toBe(false);
  });
});
