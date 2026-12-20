import { describe, expect, it, vi } from "vitest";
import { runTrain, type TrainWorkerLike } from "./trainClient";
import type { TrainFrame, TrainRequest, TrainResponse, TrainStats } from "./trainProtocol";

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
class FakeWorker implements TrainWorkerLike {
  onmessage: ((e: { data: TrainResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: TrainRequest[] = [];
  terminated = 0;
  postMessage(m: TrainRequest) {
    this.sent.push(m);
  }
  terminate() {
    this.terminated++;
  }
  say(m: DistributiveOmit<TrainResponse, "id">) {
    this.onmessage?.({ data: { ...m, id: this.sent[0]!.id } as TrainResponse });
  }
}
const frames: TrainFrame[] = [{ name: "frame-001.jpg", jpeg: new Blob(["j"]), mask: new Blob(["m"]) }];
const stats: TrainStats = { frames: 1, registered: 1, splats: 10, iterations: 8000, poses: "ok", seconds: { decode: 1, solve: 2, seed: 0, train: 3, export: 0 } };

describe("runTrain", () => {
  it("sends the frames and preset to a fresh worker, reports progress, hands back the splat and ends the worker", async () => {
    const w = new FakeWorker();
    const seen: number[] = [];
    const p = runTrain(() => w, frames, "draft", { onProgress: (x) => seen.push(x.fraction) });
    expect(w.sent[0]).toMatchObject({ preset: "draft", frames });
    w.say({ type: "progress", stage: "decode", fraction: 0.05 });
    w.say({ type: "progress", stage: "train", fraction: 0.7, iter: 3000, splats: 120000 });
    const ply = new Uint8Array([1, 2, 3]);
    w.say({ type: "done", ply, stats });
    expect(await p).toEqual({ ok: true, ply, stats });
    expect(seen).toEqual([0.05, 0.7]);
    expect(w.terminated).toBe(1);
  });
  it("fails with the worker's code", async () => {
    const w = new FakeWorker();
    const p = runTrain(() => w, frames, "draft", {});
    w.say({ type: "error", code: "no_poses" });
    expect(await p).toEqual({ ok: false, code: "no_poses" });
    expect(w.terminated).toBe(1);
  });
  it("ignores another run's answers", async () => {
    const w = new FakeWorker();
    const p = runTrain(() => w, frames, "draft", {});
    w.onmessage?.({ data: { id: 999, type: "error", code: "x" } });
    w.say({ type: "done", ply: new Uint8Array(1), stats });
    expect((await p).ok).toBe(true);
  });
  it("stops at once when cancelled, and does not start when already cancelled or when the worker cannot be made", async () => {
    const w = new FakeWorker();
    const ac = new AbortController();
    const p = runTrain(() => w, frames, "draft", { signal: ac.signal });
    ac.abort();
    expect(await p).toEqual({ ok: false, code: "aborted" });
    expect(w.terminated).toBe(1);
    const make = vi.fn(() => new FakeWorker());
    expect(await runTrain(make, frames, "draft", { signal: ac.signal })).toEqual({ ok: false, code: "aborted" });
    expect(make).not.toHaveBeenCalled();
    expect(await runTrain(() => { throw new Error("x"); }, frames, "draft", {})).toEqual({ ok: false, code: "worker_crashed" });
  });
  it("gives up on a worker that goes quiet, and on a crashed one", async () => {
    vi.useFakeTimers();
    try {
      const w = new FakeWorker();
      const p = runTrain(() => w, frames, "draft", { stallMs: 1000 });
      await vi.advanceTimersByTimeAsync(1001);
      expect(await p).toEqual({ ok: false, code: "worker_timeout" });
      const c = new FakeWorker();
      const q = runTrain(() => c, frames, "draft", {});
      c.onerror?.();
      expect(await q).toEqual({ ok: false, code: "worker_crashed" });
    } finally {
      vi.useRealTimers();
    }
  });
  it("refuses no frames", async () => {
    expect(await runTrain(() => new FakeWorker(), [], "draft", {})).toEqual({ ok: false, code: "too_few_frames" });
  });
});
