import { describe, expect, it, vi } from "vitest";
import { runMasks, type MasksWorkerLike } from "./masksClient";
import type { MasksRequest, MasksResponse } from "./masksProtocol";

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
class FakeWorker implements MasksWorkerLike {
  onmessage: ((e: { data: MasksResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: MasksRequest[] = [];
  terminated = 0;
  postMessage(m: MasksRequest) {
    this.sent.push(m);
  }
  terminate() {
    this.terminated++;
  }
  say(m: DistributiveOmit<MasksResponse, "id">) {
    this.onmessage?.({ data: { ...m, id: this.sent[0]!.id } as MasksResponse });
  }
}
const frames = [new Blob(["a"]), new Blob(["b"]), new Blob(["c"])];
const good = { coverage: 0.2, edge: 0 };

describe("runMasks", () => {
  it("hands the frames to a fresh worker and collects one result per frame in order, then ends the worker", async () => {
    const w = new FakeWorker();
    const seen: number[] = [];
    const p = runMasks(() => w, frames, { onProgress: (p) => seen.push(Math.round(p.fraction * 3)) });
    expect(w.sent[0]!.frames).toBe(frames);
    const m1 = new Blob(["m1"]);
    w.say({ type: "progress", stage: "masks", fraction: 1 / 3 });
    w.say({ type: "mask", index: 1, stats: good, mask: m1 }); // out of order on purpose
    w.say({ type: "mask", index: 0, stats: { coverage: 0, edge: 0 } });
    w.say({ type: "mask", index: 2, stats: good, mask: new Blob(["m2"]) });
    w.say({ type: "done", ms: 1234 });
    const r = await p;
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ms).toBe(1234);
    expect(r.results.map((x) => x.stats.coverage)).toEqual([0, 0.2, 0.2]);
    expect(r.results[0]!.mask).toBeUndefined();
    expect(r.results[1]!.mask).toBe(m1);
    expect(seen).toEqual([1]);
    expect(w.terminated).toBe(1);
  });
  it("fails with the worker's code, and ends the worker", async () => {
    const w = new FakeWorker();
    const p = runMasks(() => w, frames, {});
    w.say({ type: "error", code: "model_unavailable" });
    expect(await p).toEqual({ ok: false, code: "model_unavailable" });
    expect(w.terminated).toBe(1);
  });
  it("fails when the worker finishes without answering for every frame", async () => {
    const w = new FakeWorker();
    const p = runMasks(() => w, frames, {});
    w.say({ type: "mask", index: 0, stats: good, mask: new Blob(["m"]) });
    w.say({ type: "done", ms: 1 });
    expect(await p).toEqual({ ok: false, code: "ai_failed" });
  });
  it("ignores answers for another run and for frames that do not exist", async () => {
    const w = new FakeWorker();
    const p = runMasks(() => w, [frames[0]!], {});
    w.onmessage?.({ data: { id: 999, type: "error", code: "x" } });
    w.say({ type: "mask", index: 7, stats: good });
    w.say({ type: "mask", index: 0, stats: good, mask: new Blob(["m"]) });
    w.say({ type: "done", ms: 1 });
    expect((await p).ok).toBe(true);
  });
  it("stops at once when cancelled, ending the worker", async () => {
    const w = new FakeWorker();
    const ac = new AbortController();
    const p = runMasks(() => w, frames, { signal: ac.signal });
    ac.abort();
    expect(await p).toEqual({ ok: false, code: "aborted" });
    expect(w.terminated).toBe(1);
  });
  it("does not start a worker when already cancelled, or when it cannot be made", async () => {
    const ac = new AbortController();
    ac.abort();
    const make = vi.fn(() => new FakeWorker());
    expect(await runMasks(make, frames, { signal: ac.signal })).toEqual({ ok: false, code: "aborted" });
    expect(make).not.toHaveBeenCalled();
    expect(await runMasks(() => { throw new Error("x"); }, frames, {})).toEqual({ ok: false, code: "worker_crashed" });
  });
  it("gives up on a worker that goes quiet, and on a crashed one", async () => {
    vi.useFakeTimers();
    try {
      const w = new FakeWorker();
      const p = runMasks(() => w, frames, { stallMs: 1000 });
      await vi.advanceTimersByTimeAsync(1001);
      expect(await p).toEqual({ ok: false, code: "worker_timeout" });
      const c = new FakeWorker();
      const q = runMasks(() => c, frames, {});
      c.onerror?.();
      expect(await q).toEqual({ ok: false, code: "worker_crashed" });
    } finally {
      vi.useRealTimers();
    }
  });
  it("refuses no frames", async () => {
    expect(await runMasks(() => new FakeWorker(), [], {})).toEqual({ ok: false, code: "ai_failed" });
  });
});
