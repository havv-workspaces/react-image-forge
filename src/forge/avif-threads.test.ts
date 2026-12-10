import { describe, expect, it, vi } from "vitest";
import { allowOwnOriginWorkerUrls, avifThreadCount, raceTimeout, shouldRetryWithoutThreads } from "./avif-threads";

describe("avifThreadCount", () => {
  const ok = { crossOriginIsolated: true, hardwareConcurrency: 8, hasThreadsPackage: true };

  it("uses the threads package on an isolated page with more than two cores", () => {
    expect(avifThreadCount(ok)).toBe(4);
  });

  it("falls back (0) when the page is not cross-origin isolated", () => {
    expect(avifThreadCount({ ...ok, crossOriginIsolated: false })).toBe(0);
  });

  it("falls back (0) on two cores or fewer, and on unknown or odd values", () => {
    for (const hardwareConcurrency of [2, 1, 0, Number.NaN, -3, undefined as unknown as number]) {
      expect(avifThreadCount({ ...ok, hardwareConcurrency })).toBe(0);
    }
  });

  it("falls back (0) when the release has no threads package", () => {
    expect(avifThreadCount({ ...ok, hasThreadsPackage: false })).toBe(0);
  });

  it("leaves one core to the page and caps the pool at 4", () => {
    expect(avifThreadCount({ ...ok, hardwareConcurrency: 3 })).toBe(2);
    expect(avifThreadCount({ ...ok, hardwareConcurrency: 4 })).toBe(3);
    expect(avifThreadCount({ ...ok, hardwareConcurrency: 5 })).toBe(4);
    expect(avifThreadCount({ ...ok, hardwareConcurrency: 64 })).toBe(4);
  });
});

describe("allowOwnOriginWorkerUrls", () => {
  const origin = "https://forge.example";
  function policy() {
    let rules: { createScriptURL(u: string): string } | undefined;
    allowOwnOriginWorkerUrls({ trustedTypes: { createPolicy: (_n: string, r: object) => void (rules = r as typeof rules) } }, origin);
    return rules!;
  }

  it("lets the pool start workers from blob: URLs of this origin and from this origin's files", () => {
    const p = policy();
    expect(p.createScriptURL("blob:https://forge.example/3f2a")).toBe("blob:https://forge.example/3f2a");
    expect(p.createScriptURL("/assets/helper.js")).toBe("/assets/helper.js");
  });

  it("refuses every other origin and scheme", () => {
    const p = policy();
    for (const bad of ["https://evil.example/x.js", "blob:https://evil.example/3f2a", "data:text/javascript,1", "javascript:1"]) {
      expect(() => p.createScriptURL(bad), bad).toThrow(/Blocked/);
    }
  });

  it("does nothing without Trusted Types, and survives an existing default policy", () => {
    expect(() => allowOwnOriginWorkerUrls({}, origin)).not.toThrow();
    const dup = { trustedTypes: { createPolicy: () => { throw new TypeError("exists"); } } };
    expect(() => allowOwnOriginWorkerUrls(dup, origin)).not.toThrow();
  });
});

describe("raceTimeout", () => {
  it("passes the value through when the promise settles in time", async () => {
    await expect(raceTimeout(Promise.resolve(7), 1000)).resolves.toBe(7);
    await expect(raceTimeout(Promise.reject(new Error("x")), 1000)).rejects.toThrow("x");
  });

  it("rejects with `timeout` when it does not, and stops its timer when it does", async () => {
    vi.useFakeTimers();
    try {
      const never = raceTimeout(new Promise<never>(() => {}), 5000);
      const assertion = expect(never).rejects.toThrow("timeout");
      await vi.advanceTimersByTimeAsync(5000);
      await assertion;
      await raceTimeout(Promise.resolve(1), 5000);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("shouldRetryWithoutThreads", () => {
  it("retries on the single-thread package for anything but a fault of the input", () => {
    for (const msg of ["too_large", "encode_failed", "unreachable", "RuntimeError: memory access out of bounds", "worker thread died"]) {
      expect(shouldRetryWithoutThreads(new Error(msg)), msg).toBe(true);
    }
    expect(shouldRetryWithoutThreads("not an Error")).toBe(true);
  });

  it("does not retry the codes that the single-thread package would return again", () => {
    for (const msg of ["corrupt", "too_many_pixels", "bad_options", "unsupported", "unknown_format"]) {
      expect(shouldRetryWithoutThreads(new Error(msg)), msg).toBe(false);
    }
  });
});
