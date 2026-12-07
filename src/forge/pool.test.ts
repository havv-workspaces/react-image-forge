import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ForgePool, defaultPoolSize } from "./pool";
import type { ConvertOptions, ConvertResult, WorkerRequest } from "./types";

const OPTS: ConvertOptions = { target: "png", quality: 80 };
const OK = (n: number): ConvertResult => ({
  ok: true,
  bytes: new Uint8Array([n]).buffer as ArrayBuffer,
  mime: "image/png",
  extension: "png",
});

class FakeWorker {
  static all: FakeWorker[] = [];
  received: WorkerRequest[] = [];
  transfers: Transferable[][] = [];
  terminated = false;
  private l = new Map<string, Set<(e: unknown) => void>>();
  constructor() {
    FakeWorker.all.push(this);
  }
  addEventListener(t: string, f: (e: unknown) => void) {
    if (!this.l.has(t)) this.l.set(t, new Set());
    this.l.get(t)!.add(f);
  }
  removeEventListener(t: string, f: (e: unknown) => void) {
    this.l.get(t)?.delete(f);
  }
  postMessage(msg: WorkerRequest, transfer: Transferable[] = []) {
    this.received.push(msg);
    this.transfers.push(transfer);
  }
  terminate() {
    this.terminated = true;
  }
  emit(t: string, e: unknown) {
    for (const f of [...(this.l.get(t) ?? [])]) f(e);
  }
  reply(id: number, result: ConvertResult) {
    this.emit("message", { data: { id, result } });
  }
}

const make = () => new FakeWorker() as unknown as Worker;
const buf = () => new ArrayBuffer(4);

beforeEach(() => {
  FakeWorker.all = [];
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("ForgePool", () => {
  it("runs at most size jobs at once", async () => {
    const pool = new ForgePool(2, make);
    const ps = [1, 2, 3, 4].map(() => pool.convert(buf(), OPTS));
    const posted = () => FakeWorker.all.reduce((n, w) => n + w.received.length, 0);
    expect(posted()).toBe(2);
    expect(pool.pending()).toBe(4);
    const w0 = FakeWorker.all[0];
    w0.reply(w0.received[0].id, OK(1));
    await ps[0];
    expect(posted()).toBe(3);
    expect(pool.pending()).toBe(3);
    pool.terminate();
  });

  it("transfers the input buffer", () => {
    const pool = new ForgePool(1, make);
    const b = buf();
    void pool.convert(b, OPTS);
    expect(FakeWorker.all[0].transfers[0]).toEqual([b]);
    pool.terminate();
  });

  it("resolves in submission order per job id, not completion order", async () => {
    const pool = new ForgePool(2, make);
    const a = pool.convert(buf(), OPTS);
    const b = pool.convert(buf(), OPTS);
    const [w0, w1] = FakeWorker.all;
    w1.reply(w1.received[0].id, OK(2));
    w0.reply(w0.received[0].id, OK(1));
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra.ok && new Uint8Array(ra.bytes)[0]).toBe(1);
    expect(rb.ok && new Uint8Array(rb.bytes)[0]).toBe(2);
    pool.terminate();
  });

  it("crashed worker yields worker_crashed and is replaced", async () => {
    const pool = new ForgePool(1, make);
    const a = pool.convert(buf(), OPTS);
    const b = pool.convert(buf(), OPTS);
    FakeWorker.all[0].emit("error", new Event("error"));
    expect(await a).toEqual({ ok: false, code: "worker_crashed" });
    expect(FakeWorker.all[0].terminated).toBe(true);
    expect(FakeWorker.all).toHaveLength(2);
    const w = FakeWorker.all[1];
    w.reply(w.received[0].id, OK(5));
    expect((await b).ok).toBe(true);
    expect(pool.health().replaced).toBe(1);
    pool.terminate();
  });

  it("messageerror also crashes the job", async () => {
    const pool = new ForgePool(1, make);
    const a = pool.convert(buf(), OPTS);
    FakeWorker.all[0].emit("messageerror", {});
    expect(await a).toEqual({ ok: false, code: "worker_crashed" });
    pool.terminate();
  });

  it("oom message maps to worker_oom and the worker is replaced", async () => {
    const pool = new ForgePool(1, make);
    const a = pool.convert(buf(), OPTS);
    const w = FakeWorker.all[0];
    w.reply(w.received[0].id, { ok: false, code: "worker_oom" });
    expect(await a).toEqual({ ok: false, code: "worker_oom" });
    expect(w.terminated).toBe(true);
    expect(FakeWorker.all).toHaveLength(2);
    pool.terminate();
  });

  it("ordinary failure codes do not replace the worker", async () => {
    const pool = new ForgePool(1, make);
    const a = pool.convert(buf(), OPTS);
    const w = FakeWorker.all[0];
    w.reply(w.received[0].id, { ok: false, code: "corrupt" });
    await a;
    expect(w.terminated).toBe(false);
    expect(FakeWorker.all).toHaveLength(1);
    pool.terminate();
  });

  it("watchdog kills a job after timeoutMs and the next job still runs", async () => {
    const pool = new ForgePool(1, make, { timeoutMs: 60_000 });
    const a = pool.convert(buf(), OPTS);
    const b = pool.convert(buf(), OPTS);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(FakeWorker.all[0].terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await a).toEqual({ ok: false, code: "worker_timeout" });
    expect(FakeWorker.all[0].terminated).toBe(true);
    expect(FakeWorker.all).toHaveLength(2);
    const w = FakeWorker.all[1];
    expect(w.received).toHaveLength(1);
    w.reply(w.received[0].id, OK(2));
    expect((await b).ok).toBe(true);
    pool.terminate();
  });

  it("timeout is measured from job start not from queueing", async () => {
    const pool = new ForgePool(1, make, { timeoutMs: 1000 });
    const a = pool.convert(buf(), OPTS);
    const b = pool.convert(buf(), OPTS);
    await vi.advanceTimersByTimeAsync(900);
    const w0 = FakeWorker.all[0];
    w0.reply(w0.received[0].id, OK(1));
    await a;
    // b started at t=900; at t=1500 it has run 600ms only
    await vi.advanceTimersByTimeAsync(600);
    expect(w0.received).toHaveLength(2);
    expect(w0.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(400);
    expect(await b).toEqual({ ok: false, code: "worker_timeout" });
    pool.terminate();
  });

  it("late reply after timeout is ignored", async () => {
    const pool = new ForgePool(1, make, { timeoutMs: 1000 });
    const a = pool.convert(buf(), OPTS);
    const old = FakeWorker.all[0];
    const oldId = old.received[0].id;
    await vi.advanceTimersByTimeAsync(1000);
    expect(await a).toEqual({ ok: false, code: "worker_timeout" });
    const b = pool.convert(buf(), OPTS);
    const fresh = FakeWorker.all[1];
    old.reply(oldId, OK(99)); // zombie message
    old.reply(fresh.received[0].id, OK(98)); // even with a colliding id
    let settled = false;
    void b.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    fresh.reply(fresh.received[0].id, OK(1));
    const r = await b;
    expect(r.ok && new Uint8Array(r.bytes)[0]).toBe(1);
    pool.terminate();
  });

  it("settled jobs clear their watchdog timer", async () => {
    const pool = new ForgePool(1, make, { timeoutMs: 1000 });
    const a = pool.convert(buf(), OPTS);
    const w = FakeWorker.all[0];
    w.reply(w.received[0].id, OK(1));
    await a;
    expect(vi.getTimerCount()).toBe(0);
    pool.terminate();
  });

  it("terminate() settles queued and running jobs without leaking timers", async () => {
    const pool = new ForgePool(1, make, { timeoutMs: 1000 });
    const a = pool.convert(buf(), OPTS);
    const b = pool.convert(buf(), OPTS);
    pool.terminate();
    expect(await a).toEqual({ ok: false, code: "worker_crashed" });
    expect(await b).toEqual({ ok: false, code: "worker_crashed" });
    expect(vi.getTimerCount()).toBe(0);
    expect(pool.pending()).toBe(0);
    expect(FakeWorker.all.every((w) => w.terminated)).toBe(true);
    expect(await pool.convert(buf(), OPTS)).toEqual({ ok: false, code: "worker_crashed" });
  });

  it("gives up on a slot after 3 consecutive replacement failures", async () => {
    let calls = 0;
    let fail = false;
    const mk = () => {
      calls++;
      if (fail) throw new Error("no worker");
      return make();
    };
    const pool = new ForgePool(1, mk);
    const a = pool.convert(buf(), OPTS);
    fail = true;
    FakeWorker.all[0].emit("error", {});
    expect(await a).toEqual({ ok: false, code: "worker_crashed" });
    expect(calls).toBe(1 + 3);
    expect(pool.health().dead).toBe(1);
    expect(await pool.convert(buf(), OPTS)).toEqual({ ok: false, code: "worker_crashed" });
    expect(calls).toBe(4);
    pool.terminate();
  });

  it("defaultPoolSize follows hardwareConcurrency, clamped to 1..4", () => {
    const set = (n: number | undefined) => vi.stubGlobal("navigator", { hardwareConcurrency: n });
    set(16);
    expect(defaultPoolSize()).toBe(4);
    set(4);
    expect(defaultPoolSize()).toBe(3);
    set(2);
    expect(defaultPoolSize()).toBe(1);
    set(1);
    expect(defaultPoolSize()).toBe(1);
    set(undefined);
    expect(defaultPoolSize()).toBe(1);
    vi.unstubAllGlobals();
  });
});
