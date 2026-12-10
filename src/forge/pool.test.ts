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

  it("an AVIF package that failed to load replaces the worker, so a retry imports it again (a failed import is cached per worker)", async () => {
    const pool = new ForgePool(1, make);
    const a = pool.convert(buf(), OPTS);
    const w = FakeWorker.all[0];
    w.reply(w.received[0].id, { ok: false, code: "avif_unavailable" });
    expect(await a).toEqual({ ok: false, code: "avif_unavailable" });
    expect(w.terminated).toBe(true);
    expect(FakeWorker.all).toHaveLength(2);
    pool.terminate();
  });

  it("being offline for AVIF again and again never kills the slot", async () => {
    const pool = new ForgePool(1, make);
    for (let i = 0; i < 5; i++) {
      const a = pool.convert(buf(), OPTS);
      const w = FakeWorker.all[FakeWorker.all.length - 1];
      w.reply(w.received[0].id, { ok: false, code: "avif_unavailable" });
      expect(await a).toEqual({ ok: false, code: "avif_unavailable" });
    }
    expect(pool.health().dead).toBe(0);
    const ok = pool.convert(buf(), OPTS);
    const w = FakeWorker.all[FakeWorker.all.length - 1];
    w.reply(w.received[0].id, { ok: true, bytes: new ArrayBuffer(1), mime: "image/png", extension: "png" });
    expect((await ok).ok).toBe(true);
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
    expect(calls).toBe(3); // initial + 2 failed attempts (crash counted as the first failure)
    expect(pool.health().dead).toBe(1);
    expect(await pool.convert(buf(), OPTS)).toEqual({ ok: false, code: "worker_crashed" });
    expect(calls).toBe(3);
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

describe("ForgePool failure limits", () => {
  it("idle worker error events respawn with backoff, then the slot goes dead after 3", async () => {
    const pool = new ForgePool(1, make);
    const last = () => FakeWorker.all[FakeWorker.all.length - 1];
    last().emit("error", {});
    expect(FakeWorker.all).toHaveLength(1); // backoff, not instant
    await vi.advanceTimersByTimeAsync(250);
    expect(FakeWorker.all).toHaveLength(2);
    last().emit("error", {});
    await vi.advanceTimersByTimeAsync(499);
    expect(FakeWorker.all).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeWorker.all).toHaveLength(3);
    last().emit("error", {});
    await vi.advanceTimersByTimeAsync(10_000);
    expect(FakeWorker.all).toHaveLength(3);
    expect(pool.health().dead).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(await pool.convert(buf(), OPTS)).toEqual({ ok: false, code: "worker_crashed" });
    pool.terminate();
  });

  it("a worker failing on 3 different first jobs goes dead while other slots keep serving", async () => {
    const pool = new ForgePool(2, make);
    const healthy = FakeWorker.all[1];
    const slot0 = () => FakeWorker.all.filter((w) => !w.terminated && w !== healthy)[0];
    for (let i = 0; i < 3; i++) {
      const jobs = [pool.convert(buf(), OPTS), pool.convert(buf(), OPTS)];
      healthy.reply(healthy.received.at(-1)!.id, OK(1));
      slot0().emit("error", {});
      const rs = await Promise.all(jobs);
      expect(rs.map((r) => r.ok)).toEqual([false, true]);
    }
    expect(pool.health().dead).toBe(1);
    expect(pool.health().alive).toBe(1);
    const p = pool.convert(buf(), OPTS);
    healthy.reply(healthy.received.at(-1)!.id, OK(7));
    expect((await p).ok).toBe(true);
    pool.terminate();
  });

  it("a healthy reply resets the failure counter (fail, fail, success, fail is not dead)", async () => {
    const pool = new ForgePool(1, make);
    const live = () => FakeWorker.all.filter((w) => !w.terminated).at(-1)!;
    const failOne = async () => {
      const p = pool.convert(buf(), OPTS);
      live().emit("error", {});
      await p;
    };
    await failOne();
    await failOne();
    const p = pool.convert(buf(), OPTS);
    live().reply(live().received[0].id, OK(1));
    await p;
    await failOne();
    expect(pool.health().dead).toBe(0);
    await failOne();
    expect(pool.health().dead).toBe(0);
    await failOne();
    expect(pool.health().dead).toBe(1);
    pool.terminate();
  });

  it("a timeout on a slot with prior successes does not count toward dead", async () => {
    const pool = new ForgePool(1, make, { timeoutMs: 1000 });
    const live = () => FakeWorker.all.filter((w) => !w.terminated).at(-1)!;
    const ok = pool.convert(buf(), OPTS);
    live().reply(live().received[0].id, OK(1));
    await ok;
    for (let i = 0; i < 5; i++) {
      const p = pool.convert(buf(), OPTS);
      await vi.advanceTimersByTimeAsync(1000);
      expect(await p).toEqual({ ok: false, code: "worker_timeout" });
    }
    expect(pool.health().dead).toBe(0);
    pool.terminate();
  });

  it("timeouts on a slot that never replied do count toward dead", async () => {
    const pool = new ForgePool(1, make, { timeoutMs: 1000 });
    for (let i = 0; i < 3; i++) {
      const p = pool.convert(buf(), OPTS);
      await vi.advanceTimersByTimeAsync(1000);
      await p;
    }
    expect(pool.health().dead).toBe(1);
    pool.terminate();
  });

  it("a poison file is never retried", async () => {
    const pool = new ForgePool(1, make);
    const p = pool.convert(buf(), OPTS);
    FakeWorker.all[0].emit("error", {});
    expect(await p).toEqual({ ok: false, code: "worker_crashed" });
    expect(FakeWorker.all.reduce((n, w) => n + w.received.length, 0)).toBe(1);
    pool.terminate();
  });
});

describe("ForgePool per-job timeout", () => {
  it("a job with a larger timeoutMs survives 60s; a normal job does not", async () => {
    const pool = new ForgePool(2, make);
    const slow = pool.convert(buf(), OPTS, { timeoutMs: 240_000 });
    const norm = pool.convert(buf(), OPTS);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await norm).toEqual({ ok: false, code: "worker_timeout" });
    expect(FakeWorker.all[0].terminated).toBe(false);
    FakeWorker.all[0].reply(FakeWorker.all[0].received[0].id, OK(1));
    expect((await slow).ok).toBe(true);
    pool.terminate();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("per-job timeout fires at its own limit", async () => {
    const pool = new ForgePool(1, make);
    const a = pool.convert(buf(), OPTS, { timeoutMs: 5000 });
    await vi.advanceTimersByTimeAsync(4999);
    expect(FakeWorker.all[0].terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await a).toEqual({ ok: false, code: "worker_timeout" });
    pool.terminate();
  });

  it("a per-job timeout on a never-replied slot still counts as a failure", async () => {
    const pool = new ForgePool(1, make);
    const a = pool.convert(buf(), OPTS, { timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    await a;
    expect(pool.health().replaced).toBe(1);
    // slot with prior success: not counted
    for (let i = 0; i < 4; i++) {
      const w = FakeWorker.all[FakeWorker.all.length - 1];
      const p = pool.convert(buf(), OPTS, { timeoutMs: 1000 });
      w.reply(w.received[0].id, OK(1));
      await p;
      const p2 = pool.convert(buf(), OPTS, { timeoutMs: 1000 });
      await vi.advanceTimersByTimeAsync(1000);
      await p2;
    }
    expect(pool.health().dead).toBe(0);
    pool.terminate();
  });
});

describe("ForgePool recycling", () => {
  const BIG = 9 * 1024 * 1024;
  it("recycles the worker after a big job, not after a small one", async () => {
    const pool = new ForgePool(1, make);
    const small = pool.convert(new ArrayBuffer(1024 * 1024), OPTS);
    FakeWorker.all[0].reply(FakeWorker.all[0].received[0].id, OK(1));
    await small;
    expect(FakeWorker.all).toHaveLength(1);
    const big = pool.convert(new ArrayBuffer(BIG), OPTS);
    FakeWorker.all[0].reply(FakeWorker.all[0].received[1].id, OK(2));
    expect((await big).ok).toBe(true);
    expect(FakeWorker.all[0].terminated).toBe(true);
    expect(FakeWorker.all).toHaveLength(2);
    expect(pool.health().replaced).toBe(1);
    pool.terminate();
  });

  it("recycles after an error result too, and the next job runs on the fresh worker", async () => {
    const pool = new ForgePool(1, make);
    const a = pool.convert(new ArrayBuffer(BIG), OPTS);
    const b = pool.convert(buf(), OPTS);
    FakeWorker.all[0].reply(FakeWorker.all[0].received[0].id, { ok: false, code: "corrupt" });
    expect(await a).toEqual({ ok: false, code: "corrupt" });
    expect(FakeWorker.all[0].received).toHaveLength(1);
    expect(FakeWorker.all).toHaveLength(2);
    const w = FakeWorker.all[1];
    expect(w.received).toHaveLength(1);
    w.reply(w.received[0].id, OK(3));
    expect((await b).ok).toBe(true);
    pool.terminate();
  });

  it("recycle does not count as a failure (3 recycles never kill the slot)", async () => {
    const pool = new ForgePool(1, make);
    for (let i = 0; i < 5; i++) {
      const w = FakeWorker.all[FakeWorker.all.length - 1];
      const p = pool.convert(new ArrayBuffer(BIG), OPTS);
      w.reply(w.received[0].id, OK(i));
      await p;
    }
    expect(pool.health().dead).toBe(0);
    expect(pool.health().replaced).toBe(5);
    pool.terminate();
  });

  it("late messages from the recycled worker are ignored", async () => {
    const pool = new ForgePool(1, make);
    const a = pool.convert(new ArrayBuffer(BIG), OPTS);
    const old = FakeWorker.all[0];
    const id = old.received[0].id;
    old.reply(id, OK(1));
    await a;
    const b = pool.convert(buf(), OPTS);
    old.reply(id + 1, OK(9));
    old.emit("error", new Event("error"));
    expect(pool.pending()).toBe(1);
    const w = FakeWorker.all[1];
    w.reply(w.received[0].id, OK(2));
    expect((await b).ok).toBe(true);
    pool.terminate();
  });

  it("recycleAfterBytes is configurable and terminate() after recycle leaks no timers", async () => {
    const pool = new ForgePool(1, make, { timeoutMs: 1000, recycleAfterBytes: 2 });
    const a = pool.convert(buf(), OPTS);
    FakeWorker.all[0].reply(FakeWorker.all[0].received[0].id, OK(1));
    await a;
    expect(FakeWorker.all).toHaveLength(2);
    void pool.convert(buf(), OPTS);
    pool.terminate();
    expect(FakeWorker.all.every((w) => w.terminated)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
