import { describe, expect, it, vi } from "vitest";
import { createHqDriver, type HqWorkerLike } from "./hqDriver";
import type { HqRequest, HqResponse, HqValue, TrainFrame } from "./trainProtocol";

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
class FakeWorker implements HqWorkerLike {
  onmessage: ((e: { data: HqResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: HqRequest[] = [];
  terminated = 0;
  /** Answers every request at once with these values, unless told otherwise. */
  auto: Partial<Record<HqRequest["op"], HqValue | { error: string }>> = {};
  postMessage(m: HqRequest) {
    this.sent.push(m);
    const a = this.auto[m.op];
    if (!a) return;
    queueMicrotask(() => this.onmessage?.({ data: "error" in a ? { id: m.id, type: "error", code: a.error } : { id: m.id, type: "done", value: a } }));
  }
  terminate() {
    this.terminated++;
  }
  say(m: DistributiveOmit<HqResponse, "id">) {
    this.onmessage?.({ data: { ...m, id: this.sent.at(-1)!.id } as HqResponse });
  }
}
const frames: TrainFrame[] = [{ name: "f.jpg", jpeg: new Blob(["j"]), mask: new Blob(["m"]) }];
const ok = (op: "open" | "load" | "useRecon"): HqValue => ({ op });

describe("createHqDriver", () => {
  it("opens the worker (and with it the GPU lock) before the first request, once", async () => {
    const w = new FakeWorker();
    w.auto = { open: ok("open"), load: ok("load") };
    const d = createHqDriver(() => w, {});
    await d.load(frames, () => undefined);
    await d.load(frames, () => undefined);
    expect(w.sent.map((m) => m.op)).toEqual(["open", "load", "load"]);
  });
  it("forwards progress of the current request and returns what the worker answers", async () => {
    const w = new FakeWorker();
    w.auto = { open: ok("open") };
    const d = createHqDriver(() => w, {});
    const seen: number[] = [];
    const p = d.solve((f) => seen.push(f));
    await vi.waitFor(() => expect(w.sent.map((m) => m.op)).toEqual(["open", "solve"]));
    w.say({ type: "progress", stage: "match", fraction: 0.4 });
    const coverage = { arcDeg: 340, elevationSpreadDeg: 5, verdict: "full" as const };
    w.say({ type: "done", value: { op: "solve", recon: Uint8Array.of(1), registered: 9, total: 10, coverage } });
    expect(await p).toEqual({ recon: Uint8Array.of(1), registered: 9, total: 10, coverage });
    expect(seen).toEqual([0.4]);
  });
  it("asks for training with the preset's iteration count and returns the .ply", async () => {
    const w = new FakeWorker();
    w.auto = { open: ok("open"), train: { op: "train", ply: Uint8Array.of(1, 2), summary: { splats: 5, iterations: 8000 } } };
    const d = createHqDriver(() => w, {});
    expect(await d.train("draft", () => undefined)).toEqual(Uint8Array.of(1, 2));
    expect(w.sent.at(-1)).toMatchObject({ op: "train", maxIters: 8000 });
  });
  it("turns a worker error into an Error whose code is the worker's", async () => {
    const w = new FakeWorker();
    w.auto = { open: ok("open"), solve: { error: "gpu_lost" } };
    const d = createHqDriver(() => w, {});
    await expect(d.solve(() => undefined)).rejects.toMatchObject({ code: "gpu_lost" });
  });
  it("tells the page when it is waiting for the GPU", async () => {
    const w = new FakeWorker();
    const waiting = vi.fn();
    const d = createHqDriver(() => w, { onWaiting: waiting });
    const p = d.load(frames, () => undefined);
    await vi.waitFor(() => expect(w.sent).toHaveLength(1));
    w.say({ type: "progress", stage: "waiting", fraction: 0 });
    expect(waiting).toHaveBeenCalledTimes(1);
    w.say({ type: "done", value: ok("open") });
    await vi.waitFor(() => expect(w.sent).toHaveLength(2));
    w.say({ type: "done", value: ok("load") });
    await p;
  });
  it("ends the worker and rejects with `aborted` when cancelled", async () => {
    const w = new FakeWorker();
    w.auto = { open: ok("open") };
    const ac = new AbortController();
    const d = createHqDriver(() => w, { signal: ac.signal });
    const p = d.solve(() => undefined);
    await vi.waitFor(() => expect(w.sent).toHaveLength(2));
    ac.abort();
    await expect(p).rejects.toMatchObject({ code: "aborted" });
    expect(w.terminated).toBe(1);
    await expect(d.solve(() => undefined)).rejects.toMatchObject({ code: "aborted" });
  });
  it("gives up on a worker that goes quiet, and on one that crashes", async () => {
    vi.useFakeTimers();
    try {
      const w = new FakeWorker();
      w.auto = { open: ok("open") };
      const d = createHqDriver(() => w, { stallMs: 1000 });
      const p = d.solve(() => undefined);
      const assertion = expect(p).rejects.toMatchObject({ code: "worker_timeout" });
      await vi.advanceTimersByTimeAsync(1500);
      await assertion;
      const c = new FakeWorker();
      const d2 = createHqDriver(() => c, {});
      const q = d2.solve(() => undefined);
      await vi.advanceTimersByTimeAsync(0);
      c.onerror?.();
      await expect(q).rejects.toMatchObject({ code: "worker_crashed" });
    } finally {
      vi.useRealTimers();
    }
  });
  it("restart ends the worker; the next request opens a new one", async () => {
    const made: FakeWorker[] = [];
    const create = () => {
      const w = new FakeWorker();
      w.auto = { open: ok("open"), load: ok("load") };
      made.push(w);
      return w;
    };
    const d = createHqDriver(create, {});
    await d.load(frames, () => undefined);
    await d.restart();
    expect(made[0]!.terminated).toBe(1);
    await d.load(frames, () => undefined);
    expect(made).toHaveLength(2);
    expect(made[1]!.sent.map((m) => m.op)).toEqual(["open", "load"]);
    d.dispose();
    expect(made[1]!.terminated).toBe(1);
  });
  it("cannot make a worker: crashed", async () => {
    const d = createHqDriver(() => { throw new Error("x"); }, {});
    await expect(d.load(frames, () => undefined)).rejects.toMatchObject({ code: "worker_crashed" });
  });
});
