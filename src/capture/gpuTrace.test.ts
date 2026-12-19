import { describe, expect, it, vi } from "vitest";
import { busyDurations, summarize, traceSubmits, SUBMIT_LIMIT_MS } from "./gpuTrace";

describe("busyDurations", () => {
  it("counts only the time the GPU spent on each submit: a submit queued behind another does not pay for the wait", () => {
    // submit 1 at 0 done at 50; submit 2 at 10 (queued) done at 130 -> busy 80, not 120
    expect(busyDurations([{ submitAt: 0, doneAt: 50 }, { submitAt: 10, doneAt: 130 }])).toEqual([50, 80]);
  });
  it("starts counting at the submit when the GPU was idle", () => {
    expect(busyDurations([{ submitAt: 0, doneAt: 5 }, { submitAt: 100, doneAt: 130 }])).toEqual([5, 30]);
  });
  it("never goes negative", () => {
    expect(busyDurations([{ submitAt: 10, doneAt: 5 }])).toEqual([0]);
  });
});

describe("summarize", () => {
  it("reports count, longest and how many go over the limit", () => {
    expect(summarize([10, 99, 100, 101, 250])).toEqual({ submits: 5, maxMs: 250, overLimit: 2, limitMs: SUBMIT_LIMIT_MS });
    expect(SUBMIT_LIMIT_MS).toBe(100);
  });
  it("is zero for no submits", () => {
    expect(summarize([])).toEqual({ submits: 0, maxMs: 0, overLimit: 0, limitMs: 100 });
  });
});

describe("traceSubmits", () => {
  function fakeQueue() {
    const resolvers: (() => void)[] = [];
    const calls: unknown[][] = [];
    const queue = {
      submit(...a: unknown[]) {
        calls.push(a);
        return "ret";
      },
      onSubmittedWorkDone: () => new Promise<void>((r) => resolvers.push(r)),
    };
    return { queue, resolvers, calls };
  }

  it("times each submit through the queue's own completion and calls the original", async () => {
    const { queue, resolvers, calls } = fakeQueue();
    let t = 0;
    const measures: [number, number][] = [];
    const trace = traceSubmits(queue, { now: () => t, measure: (s, e) => measures.push([s, e]) });
    expect(queue.submit(["buf"])).toBe("ret");
    t = 10;
    queue.submit(["buf2"]);
    expect(calls).toEqual([[["buf"]], [["buf2"]]]);
    t = 50;
    resolvers[0]!();
    await new Promise((r) => setTimeout(r)); // the first completion is seen at t = 50, before the clock moves on
    t = 130;
    resolvers[1]!();
    const s = await trace.summary();
    expect(s).toEqual({ submits: 2, maxMs: 80, overLimit: 0, limitMs: 100 });
    expect(measures).toEqual([[0, 50], [50, 130]]);
  });

  it("flags a submit that kept the GPU busy longer than the limit", async () => {
    const { queue, resolvers } = fakeQueue();
    let t = 0;
    const trace = traceSubmits(queue, { now: () => t });
    queue.submit([]);
    t = 400;
    resolvers[0]!();
    expect((await trace.summary()).overLimit).toBe(1);
  });

  it("puts the original submit back on stop and ignores a lost device", async () => {
    const q = { submit: vi.fn(), onSubmittedWorkDone: () => Promise.reject(new Error("lost")) };
    const original = q.submit;
    const trace = traceSubmits(q, { now: () => 0 });
    expect(q.submit).not.toBe(original);
    q.submit();
    expect(await trace.summary()).toEqual({ submits: 0, maxMs: 0, overLimit: 0, limitMs: 100 });
    trace.stop();
    expect(q.submit).toBe(original);
  });
});

describe("traceSubmits with a tag", () => {
  it("breaks the numbers down by the tag in force when each submit was sent", async () => {
    const resolvers: (() => void)[] = [];
    const q = { submit: () => undefined, onSubmittedWorkDone: () => new Promise<void>((r) => resolvers.push(r)) };
    let t = 0;
    let tag = "cutout";
    const trace = traceSubmits(q, { now: () => t, tag: () => tag });
    q.submit();
    tag = "triplane";
    t = 10;
    q.submit();
    t = 20;
    resolvers[0]!();
    await new Promise((r) => setTimeout(r));
    t = 300;
    resolvers[1]!();
    const s = await trace.summary();
    expect(s.byTag).toEqual({ cutout: { submits: 1, maxMs: 20, overLimit: 0 }, triplane: { submits: 1, maxMs: 280, overLimit: 1 } });
  });
  it("leaves byTag out when no tag is given", async () => {
    const q = { submit: () => undefined, onSubmittedWorkDone: () => Promise.resolve() };
    const trace = traceSubmits(q, { now: () => 0 });
    q.submit();
    expect("byTag" in (await trace.summary())).toBe(false);
  });
});
