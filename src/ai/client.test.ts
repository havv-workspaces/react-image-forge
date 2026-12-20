import { afterEach, describe, expect, it, vi } from "vitest";
import { AiClient, type AiRequest, type AiResponse, type AiWorkerLike } from "./client";

class FakeWorker implements AiWorkerLike {
  onmessage: ((e: { data: AiResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: AiRequest[] = [];
  terminated = false;
  postMessage(m: AiRequest) {
    this.sent.push(m);
  }
  terminate() {
    this.terminated = true;
  }
  reply(r: AiResponse) {
    this.onmessage?.({ data: r });
  }
}
let workers: FakeWorker[] = [];
const make = (timeoutMs = 300_000) =>
  new AiClient(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  }, timeoutMs);
/** Lets the queue hand the worker to the next job. */
const flush = () => new Promise<void>((r) => setTimeout(r, 0));
afterEach(() => {
  vi.useRealTimers();
  workers = [];
});

describe("AiClient", () => {
  it("sends the job and resolves with the worker's result, passing progress through", async () => {
    const c = make();
    const onProgress = vi.fn();
    const p = c.run("removeBackground", { file: new Blob() }, { onProgress });
    const id = workers[0]!.sent[0]!.id;
    expect(workers[0]!.sent[0]).toMatchObject({ op: "removeBackground" });
    workers[0]!.reply({ id, type: "progress", phase: "download", loaded: 5, total: 10, cached: false });
    workers[0]!.reply({ id, type: "progress", phase: "run", fraction: 0.5 });
    workers[0]!.reply({ id, type: "done", value: { png: new Uint8Array([1]), width: 2, height: 2 } });
    await expect(p).resolves.toEqual({ ok: true, value: { png: new Uint8Array([1]), width: 2, height: 2 } });
    expect(onProgress).toHaveBeenNthCalledWith(1, { phase: "download", loaded: 5, total: 10, cached: false });
    expect(onProgress).toHaveBeenNthCalledWith(2, { phase: "run", fraction: 0.5 });
  });

  it("passes the worker's error code through", async () => {
    const c = make();
    const p = c.run("upscale", {});
    workers[0]!.reply({ id: workers[0]!.sent[0]!.id, type: "error", code: "model_corrupt" });
    await expect(p).resolves.toEqual({ ok: false, code: "model_corrupt" });
  });

  it("keeps one worker for several jobs (the model session stays loaded), one job at a time", async () => {
    const c = make();
    const p1 = c.run("a", {});
    const p2 = c.run("b", {});
    expect(workers).toHaveLength(1);
    expect(workers[0]!.sent.map((m) => m.op)).toEqual(["a"]);
    workers[0]!.reply({ id: workers[0]!.sent[0]!.id, type: "done", value: 1 });
    await p1;
    await flush();
    expect(workers[0]!.sent.map((m) => m.op)).toEqual(["a", "b"]);
    workers[0]!.reply({ id: workers[0]!.sent[1]!.id, type: "done", value: 2 });
    await expect(p2).resolves.toEqual({ ok: true, value: 2 });
  });

  it("cancelling terminates the worker, answers `aborted`, and the next job gets a new worker", async () => {
    const c = make();
    const ctl = new AbortController();
    const p = c.run("a", {}, { signal: ctl.signal });
    ctl.abort();
    await expect(p).resolves.toEqual({ ok: false, code: "aborted" });
    expect(workers[0]!.terminated).toBe(true);
    const p2 = c.run("b", {});
    expect(workers).toHaveLength(2);
    workers[1]!.reply({ id: workers[1]!.sent[0]!.id, type: "done", value: "ok" });
    await expect(p2).resolves.toEqual({ ok: true, value: "ok" });
  });

  it("dispose ends the running job at once instead of leaving its promise hanging", async () => {
    const c = make();
    const p = c.run("a", {});
    c.dispose();
    await expect(p).resolves.toEqual({ ok: false, code: "aborted" });
    expect(workers[0]!.terminated).toBe(true);
  });

  it("download progress keeps the watchdog from firing while bytes are still arriving", async () => {
    vi.useFakeTimers();
    const c = make(1000);
    const p = c.run("a", {});
    const id = workers[0]!.sent[0]!.id;
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(800);
      workers[0]!.reply({ id, type: "progress", phase: "download", loaded: i, total: 10, cached: false });
    }
    expect(workers[0]!.terminated).toBe(false);
    workers[0]!.reply({ id, type: "done", value: 1 });
    await expect(p).resolves.toEqual({ ok: true, value: 1 });
  });

  it("a queued job that is cancelled answers `aborted` without waiting for the running one", async () => {
    const c = make();
    c.run("long", {});
    const ctl = new AbortController();
    const queued = c.run("b", {}, { signal: ctl.signal });
    ctl.abort();
    await expect(queued).resolves.toEqual({ ok: false, code: "aborted" });
    expect(workers[0]!.terminated).toBe(false); // the running job is not touched
  });

  it("an already aborted signal never starts the job", async () => {
    const c = make();
    const ctl = new AbortController();
    ctl.abort();
    await expect(c.run("a", {}, { signal: ctl.signal })).resolves.toEqual({ ok: false, code: "aborted" });
    expect(workers).toHaveLength(0);
  });

  it("times out after the watchdog, replacing the worker", async () => {
    vi.useFakeTimers();
    const c = make(1000);
    const p = c.run("a", {});
    await vi.advanceTimersByTimeAsync(1000);
    await expect(p).resolves.toEqual({ ok: false, code: "worker_timeout" });
    expect(workers[0]!.terminated).toBe(true);
  });

  it("a worker crash fails the running job and recovers", async () => {
    const c = make();
    const p = c.run("a", {});
    workers[0]!.onerror?.();
    await expect(p).resolves.toEqual({ ok: false, code: "worker_crashed" });
    const p2 = c.run("b", {});
    expect(workers).toHaveLength(2);
    workers[1]!.reply({ id: workers[1]!.sent[0]!.id, type: "done", value: 1 });
    await expect(p2).resolves.toEqual({ ok: true, value: 1 });
  });

  it("ignores answers for jobs it gave up on", async () => {
    const c = make();
    const ctl = new AbortController();
    const p = c.run("a", {}, { signal: ctl.signal });
    const stale = workers[0]!;
    const id = stale.sent[0]!.id;
    ctl.abort();
    await p;
    stale.reply({ id, type: "done", value: "late" });
    const p2 = c.run("b", {});
    await flush();
    workers[1]!.reply({ id: workers[1]!.sent[0]!.id, type: "done", value: "fresh" });
    await expect(p2).resolves.toEqual({ ok: true, value: "fresh" });
  });

  it("a worker that cannot be created fails the job", async () => {
    const c = new AiClient(() => {
      throw new Error("no worker");
    });
    await expect(c.run("a", {})).resolves.toEqual({ ok: false, code: "worker_crashed" });
  });
});

describe("AiClient waiting for the GPU", () => {
  it("treats a `waiting` message as a sign of life (the watchdog restarts) without telling the page's progress", async () => {
    vi.useFakeTimers();
    const onProgress = vi.fn();
    const c = make(1000);
    const p = c.run("removeBackground", { file: new Blob() }, { onProgress });
    await vi.advanceTimersByTimeAsync(0);
    const w = workers[0]!;
    const id = w.sent[0]!.id;
    await vi.advanceTimersByTimeAsync(900);
    w.reply({ id, type: "progress", phase: "waiting" });
    await vi.advanceTimersByTimeAsync(900); // 1800 ms in total: past the first limit, inside the restarted one
    expect(w.terminated).toBe(false);
    expect(onProgress).not.toHaveBeenCalled();
    w.reply({ id, type: "done", value: 1 });
    await expect(p).resolves.toEqual({ ok: true, value: 1 });
  });
});
