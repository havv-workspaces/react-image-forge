import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runFast3d, type Fast3dWorkerLike } from "./fast3dClient";
import type { Fast3dRequest, Fast3dResponse } from "./protocol";

class FakeWorker implements Fast3dWorkerLike {
  onmessage: ((e: { data: Fast3dResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = 0;
  posted: Fast3dRequest[] = [];
  postMessage(m: Fast3dRequest) {
    this.posted.push(m);
  }
  terminate() {
    this.terminated++;
  }
  say(m: Fast3dResponse) {
    this.onmessage?.({ data: m });
  }
}
const stats = { vertices: 3, faces: 1, parts: 1, gridSize: 8, size: [1, 1, 1] as [number, number, number], subject: { x0: 0, y0: 0, x1: 1, y1: 1 }, timingsMs: { decode: 1, cutout: 1, triplane: 1, grid: 1, mesh: 1 } };
const file = new Blob(["photo"]);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("runFast3d", () => {
  it("sends the photo and the grid size, reports progress, returns the result, and ends the worker", async () => {
    const w = new FakeWorker();
    const seen: string[] = [];
    const p = runFast3d(() => w, file, { gridSize: 128, onProgress: (x) => seen.push(`${x.stage}:${x.fraction}`) });
    expect(w.posted).toHaveLength(1);
    expect(w.posted[0]!.gridSize).toBe(128);
    expect(w.posted[0]!.file).toBe(file);
    const id = w.posted[0]!.id;
    w.say({ id, type: "progress", stage: "cutout", fraction: 0.5 });
    w.say({ id, type: "done", glb: new Uint8Array([1]), preview: new Blob(["x"]), stats });
    const r = await p;
    expect(r.ok).toBe(true);
    expect(seen).toEqual(["cutout:0.5"]);
    expect(w.terminated).toBe(1); // the GPU memory goes back to the page
  });
  it("returns the fixed code the worker sent and ends the worker", async () => {
    const w = new FakeWorker();
    const p = runFast3d(() => w, file, { gridSize: 128 });
    w.say({ id: w.posted[0]!.id, type: "error", code: "no_subject" });
    expect(await p).toEqual({ ok: false, code: "no_subject" });
    expect(w.terminated).toBe(1);
  });
  it("ignores messages for another job", async () => {
    const w = new FakeWorker();
    const p = runFast3d(() => w, file, { gridSize: 128 });
    w.say({ id: 999, type: "error", code: "gpu_lost" });
    w.say({ id: w.posted[0]!.id, type: "done", glb: new Uint8Array(1), preview: new Blob([]), stats });
    expect((await p).ok).toBe(true);
  });
  it("cancels at once: aborted, and the worker is ended", async () => {
    const w = new FakeWorker();
    const ac = new AbortController();
    const p = runFast3d(() => w, file, { gridSize: 128, signal: ac.signal });
    ac.abort();
    expect(await p).toEqual({ ok: false, code: "aborted" });
    expect(w.terminated).toBe(1);
  });
  it("does not even start when it is already cancelled", async () => {
    const ac = new AbortController();
    ac.abort();
    const create = vi.fn(() => new FakeWorker());
    expect(await runFast3d(create, file, { gridSize: 128, signal: ac.signal })).toEqual({ ok: false, code: "aborted" });
    expect(create).not.toHaveBeenCalled();
  });
  it("gives up on a worker that goes silent, but not on one that keeps reporting", async () => {
    const w = new FakeWorker();
    const p = runFast3d(() => w, file, { gridSize: 128, stallMs: 1000, totalMs: 60_000 });
    const id = w.posted[0]!.id;
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(800);
      w.say({ id, type: "progress", stage: "grid", fraction: i / 5 });
    }
    expect(w.terminated).toBe(0);
    await vi.advanceTimersByTimeAsync(1001);
    expect(await p).toEqual({ ok: false, code: "worker_timeout" });
    expect(w.terminated).toBe(1);
  });
  it("stops after the total time even if the worker keeps talking", async () => {
    const w = new FakeWorker();
    const p = runFast3d(() => w, file, { gridSize: 128, stallMs: 1000, totalMs: 3000 });
    const id = w.posted[0]!.id;
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(600);
      w.say({ id, type: "progress", stage: "grid", fraction: 0.1 });
    }
    expect(await p).toEqual({ ok: false, code: "worker_timeout" });
  });
  it("reports a crashed worker and one that cannot be created", async () => {
    const w = new FakeWorker();
    const p = runFast3d(() => w, file, { gridSize: 128 });
    w.onerror?.();
    expect(await p).toEqual({ ok: false, code: "worker_crashed" });
    expect(w.terminated).toBe(1);
    expect(await runFast3d(() => { throw new Error("no worker"); }, file, { gridSize: 128 })).toEqual({ ok: false, code: "worker_crashed" });
  });
  it("answers only once even if the worker speaks after the end", async () => {
    const w = new FakeWorker();
    const p = runFast3d(() => w, file, { gridSize: 128 });
    const id = w.posted[0]!.id;
    w.say({ id, type: "error", code: "gpu_lost" });
    w.say({ id, type: "done", glb: new Uint8Array(1), preview: new Blob([]), stats });
    expect(await p).toEqual({ ok: false, code: "gpu_lost" });
    expect(w.terminated).toBe(1);
  });
});

describe("runFast3d GPU trace", () => {
  it("asks the worker to trace when told to, and hands the summary back", async () => {
    const w = new FakeWorker();
    const gpu = { submits: 3, maxMs: 40, overLimit: 0, limitMs: 100 };
    const p = runFast3d(() => w, file, { gridSize: 128, trace: true });
    expect(w.posted[0]!.trace).toBe(true);
    w.say({ id: w.posted[0]!.id, type: "done", glb: new Uint8Array([1]), preview: new Blob(["x"]), stats, gpu });
    const r = await p;
    expect(r.ok && r.gpu).toEqual(gpu);
  });
  it("does not trace by default", async () => {
    const w = new FakeWorker();
    void runFast3d(() => w, file, { gridSize: 128 });
    expect(w.posted[0]!.trace).toBeUndefined();
  });
});
