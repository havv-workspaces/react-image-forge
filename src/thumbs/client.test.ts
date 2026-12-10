import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThumbClient, thumbTimeout, type ThumbRequest, type ThumbResponse, type ThumbWorkerLike } from "./client";

class FakeWorker implements ThumbWorkerLike {
  onmessage: ((e: { data: ThumbResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: ThumbRequest[] = [];
  terminated = false;
  postMessage(msg: ThumbRequest) {
    this.sent.push(msg);
  }
  terminate() {
    this.terminated = true;
  }
  respond(res: ThumbResponse) {
    this.onmessage?.({ data: res });
  }
}

const file = (name: string) => new File(["x"], name, { type: "image/png" });
let made: string[];
let revoked: string[];
let workers: FakeWorker[];

beforeEach(() => {
  made = [];
  revoked = [];
  workers = [];
  let n = 0;
  vi.stubGlobal("URL", { createObjectURL: () => (made.push(`blob:${++n}`), `blob:${n}`), revokeObjectURL: (u: string) => revoked.push(u) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const client = (timeoutMs = 15_000) =>
  new ThumbClient(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  }, timeoutMs);

const okRes = (id: number): ThumbResponse => ({ id, ok: true, blob: new Blob(["t"]), width: 96, height: 72 });

describe("ThumbClient", () => {
  it("resolves with an object URL when the worker answers", async () => {
    const c = client();
    const p = c.request(file("a.png"), 48);
    expect(workers[0]!.sent).toHaveLength(1);
    expect(workers[0]!.sent[0]!.size).toBe(48);
    workers[0]!.respond(okRes(workers[0]!.sent[0]!.id));
    await expect(p).resolves.toEqual({ ok: true, url: "blob:1", width: 96, height: 72 });
  });

  it("runs one job at a time, in order", async () => {
    const c = client();
    const p1 = c.request(file("a.png"), 48);
    const p2 = c.request(file("b.png"), 48);
    expect(workers[0]!.sent.map((m) => m.file.name)).toEqual(["a.png"]);
    workers[0]!.respond(okRes(workers[0]!.sent[0]!.id));
    await p1;
    expect(workers[0]!.sent.map((m) => m.file.name)).toEqual(["a.png", "b.png"]);
    workers[0]!.respond(okRes(workers[0]!.sent[1]!.id));
    await expect(p2).resolves.toMatchObject({ ok: true, url: "blob:2" });
  });

  it("cancelling a queued job resolves it as failed and never sends it", async () => {
    const c = client();
    const a = file("a.png");
    const b = file("b.png");
    const p1 = c.request(a, 48);
    const p2 = c.request(b, 48);
    c.cancel(b);
    await expect(p2).resolves.toEqual({ ok: false });
    workers[0]!.respond(okRes(workers[0]!.sent[0]!.id));
    await p1;
    expect(workers[0]!.sent.map((m) => m.file.name)).toEqual(["a.png"]);
  });

  it("cancelling the running job terminates its worker and the queue moves on at once", async () => {
    const c = client();
    const a = file("a.png");
    const p1 = c.request(a, 48);
    const p2 = c.request(file("b.png"), 48);
    c.cancel(a);
    await expect(p1).resolves.toEqual({ ok: false });
    expect(workers[0]!.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    expect(workers[1]!.sent.map((m) => m.file.name)).toEqual(["b.png"]);
    workers[0]!.respond(okRes(workers[0]!.sent[0]!.id)); // a late message from the dead worker is ignored
    expect(made).toEqual([]);
    workers[1]!.respond(okRes(workers[1]!.sent[0]!.id));
    await expect(p2).resolves.toMatchObject({ ok: true });
  });

  it("a failed decode resolves as { ok: false }", async () => {
    const c = client();
    const p = c.request(file("a.png"), 48);
    workers[0]!.respond({ id: workers[0]!.sent[0]!.id, ok: false });
    await expect(p).resolves.toEqual({ ok: false });
  });

  it("times out, replaces the worker and carries on", async () => {
    vi.useFakeTimers();
    const c = client(15_000);
    const p1 = c.request(file("a.png"), 48);
    const p2 = c.request(file("b.png"), 48);
    await vi.advanceTimersByTimeAsync(16_000); // 15 s base + 1 s for the (tiny) file's first started 2 MiB
    await expect(p1).resolves.toEqual({ ok: false });
    expect(workers[0]!.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    expect(workers[1]!.sent.map((m) => m.file.name)).toEqual(["b.png"]);
    workers[1]!.respond(okRes(workers[1]!.sent[0]!.id));
    await expect(p2).resolves.toMatchObject({ ok: true });
  });

  it("gives big files longer before timing out", async () => {
    vi.useFakeTimers();
    const c = client(15_000);
    const big = new File([new Uint8Array(4 * 1024 * 1024)], "big.png", { type: "image/png" });
    const p = c.request(big, 48);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(workers[0]!.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(p).resolves.toEqual({ ok: false });
    expect(workers[0]!.terminated).toBe(true);
  });

  it("a worker error fails the running job and recovers", async () => {
    const c = client();
    const p1 = c.request(file("a.png"), 48);
    workers[0]!.onerror?.();
    await expect(p1).resolves.toEqual({ ok: false });
    expect(workers[0]!.terminated).toBe(true);
    const p2 = c.request(file("b.png"), 48);
    expect(workers).toHaveLength(2);
    workers[1]!.respond(okRes(workers[1]!.sent[0]!.id));
    await expect(p2).resolves.toMatchObject({ ok: true });
  });

  it("fails every request when no worker can be created", async () => {
    const c = new ThumbClient(() => {
      throw new Error("no worker");
    });
    await expect(c.request(file("a.png"), 48)).resolves.toEqual({ ok: false });
  });
});

describe("thumbTimeout", () => {
  it("adds one second per started 2 MiB and caps at 60 s", () => {
    const MIB = 1024 * 1024;
    expect(thumbTimeout(15_000, 0)).toBe(15_000);
    expect(thumbTimeout(15_000, 1)).toBe(16_000);
    expect(thumbTimeout(15_000, 4 * MIB)).toBe(17_000);
    expect(thumbTimeout(15_000, 50 * MIB)).toBe(40_000);
    expect(thumbTimeout(15_000, 500 * MIB)).toBe(60_000);
  });
});
