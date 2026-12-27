import { afterEach, describe, expect, it, vi } from "vitest";
import { RpcClient, type RpcRequest, type RpcResponse, type RpcWorkerLike } from "./client";

class FakeWorker implements RpcWorkerLike {
  onmessage: ((e: { data: RpcResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: RpcRequest[] = [];
  terminated = false;
  postMessage(msg: RpcRequest) {
    this.sent.push(msg);
  }
  terminate() {
    this.terminated = true;
  }
  reply(res: RpcResponse) {
    this.onmessage?.({ data: res });
  }
}

let workers: FakeWorker[];
const client = (timeoutMs = 60_000) =>
  new RpcClient(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  }, timeoutMs);

afterEach(() => vi.useRealTimers());
const setup = () => {
  workers = [];
};

describe("RpcClient", () => {
  it("sends the op and payload and resolves with the worker's value", async () => {
    setup();
    const c = client();
    const p = c.call<number>("double", { n: 2 });
    expect(workers[0]!.sent[0]).toMatchObject({ op: "double", payload: { n: 2 } });
    workers[0]!.reply({ id: workers[0]!.sent[0]!.id, ok: true, value: 4 });
    await expect(p).resolves.toEqual({ ok: true, value: 4 });
  });

  it("passes the worker's error code through", async () => {
    setup();
    const c = client();
    const p = c.call("x", {});
    workers[0]!.reply({ id: workers[0]!.sent[0]!.id, ok: false, code: "corrupt" });
    await expect(p).resolves.toEqual({ ok: false, code: "corrupt" });
  });

  it("runs one call at a time, in order", async () => {
    setup();
    const c = client();
    const p1 = c.call("a", {});
    const p2 = c.call("b", {});
    expect(workers[0]!.sent.map((m) => m.op)).toEqual(["a"]);
    workers[0]!.reply({ id: workers[0]!.sent[0]!.id, ok: true, value: 1 });
    await p1;
    expect(workers[0]!.sent.map((m) => m.op)).toEqual(["a", "b"]);
    workers[0]!.reply({ id: workers[0]!.sent[1]!.id, ok: true, value: 2 });
    await expect(p2).resolves.toEqual({ ok: true, value: 2 });
  });

  it("times out, replaces the worker and carries on", async () => {
    setup();
    vi.useFakeTimers();
    const c = client(1000);
    const p1 = c.call("slow", {});
    const p2 = c.call("next", {});
    await vi.advanceTimersByTimeAsync(1000);
    await expect(p1).resolves.toEqual({ ok: false, code: "worker_timeout" });
    expect(workers[0]!.terminated).toBe(true);
    expect(workers[1]!.sent.map((m) => m.op)).toEqual(["next"]);
    workers[1]!.reply({ id: workers[1]!.sent[0]!.id, ok: true, value: "ok" });
    await expect(p2).resolves.toEqual({ ok: true, value: "ok" });
  });

  it("a worker error fails the running call as a crash and recovers", async () => {
    setup();
    const c = client();
    const p1 = c.call("a", {});
    workers[0]!.onerror?.();
    await expect(p1).resolves.toEqual({ ok: false, code: "worker_crashed" });
    const p2 = c.call("b", {});
    expect(workers).toHaveLength(2);
    workers[1]!.reply({ id: workers[1]!.sent[0]!.id, ok: true, value: 1 });
    await expect(p2).resolves.toEqual({ ok: true, value: 1 });
  });

  it("ignores an answer for a call it already gave up on", async () => {
    setup();
    vi.useFakeTimers();
    const c = client(500);
    const p1 = c.call("a", {});
    await vi.advanceTimersByTimeAsync(500);
    await p1;
    workers[0]!.reply({ id: 1, ok: true, value: "late" }); // from the terminated worker
    const p2 = c.call("b", {});
    workers[1]!.reply({ id: workers[1]!.sent[0]!.id, ok: true, value: "fresh" });
    await expect(p2).resolves.toEqual({ ok: true, value: "fresh" });
  });

  it("a worker that cannot be created fails every call", async () => {
    const c = new RpcClient(() => {
      throw new Error("no worker");
    });
    await expect(c.call("a", {})).resolves.toEqual({ ok: false, code: "worker_crashed" });
  });
});

describe("RpcClient.reset", () => {
  it("drops the running call and those waiting, and the next one starts a new worker", async () => {
    setup();
    const c = client();
    const running = c.call("a", {});
    const waiting = c.call("b", {});
    c.reset();
    await expect(running).resolves.toEqual({ ok: false, code: "aborted" });
    await expect(waiting).resolves.toEqual({ ok: false, code: "aborted" });
    expect(workers[0]!.terminated).toBe(true);
    void c.call("c", {});
    expect(workers[1]!.sent.map((m) => m.op)).toEqual(["c"]);
  });
});
