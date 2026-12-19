import { describe, expect, it } from "vitest";
import {
  idempotencyKey,
  memoryStores,
  recoverInterrupted,
  runJob,
  topoOrder,
  type JobEvent,
  type JobSpec,
  type StepDef,
} from "./engine";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

function step(id: string, deps: string[], run?: StepDef["run"]): StepDef {
  return { id, deps, run: run ?? (async ({ inputs }) => enc(id + ":" + Object.values(inputs).map(dec).join("+"))) };
}

describe("topoOrder", () => {
  it("puts every step after its dependencies and keeps the given order otherwise", () => {
    const order = topoOrder([step("c", ["a", "b"]), step("a", []), step("b", ["a"])]).map((s) => s.id);
    expect(order).toEqual(["a", "b", "c"]);
  });
  it("rejects a cycle, an unknown dependency and a duplicate id", () => {
    expect(() => topoOrder([step("a", ["b"]), step("b", ["a"])])).toThrow(/cycle/);
    expect(() => topoOrder([step("a", ["zzz"])])).toThrow(/unknown/);
    expect(() => topoOrder([step("a", []), step("a", [])])).toThrow(/duplicate/);
  });
});

describe("idempotencyKey", () => {
  it("is the same for the same job whatever the key order, and differs when anything changes", async () => {
    const a = await idempotencyKey("hq3d", { iters: 3000, size: 1600 }, ["h1", "h2"]);
    const b = await idempotencyKey("hq3d", { size: 1600, iters: 3000 }, ["h1", "h2"]);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await idempotencyKey("hq3d", { iters: 3001, size: 1600 }, ["h1", "h2"])).not.toBe(a);
    expect(await idempotencyKey("hq3d", { iters: 3000, size: 1600 }, ["h2", "h1"])).not.toBe(a);
    expect(await idempotencyKey("fast3d", { iters: 3000, size: 1600 }, ["h1", "h2"])).not.toBe(a);
  });
});

describe("runJob", () => {
  const spec = (steps: StepDef[]): JobSpec => ({ id: "j1", kind: "hq3d", key: "k", steps });

  it("runs steps in order, feeds each its dependencies' output and finishes succeeded", async () => {
    const { store, meta } = memoryStores();
    const events: JobEvent[] = [];
    const rec = await runJob(spec([step("a", []), step("b", ["a"]), step("c", ["b"])]), { store, meta, onEvent: (e) => events.push(e) });
    expect(rec.state).toBe("succeeded");
    expect(dec((await store.get("j1", "c"))!)).toBe("c:b:a:");
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
    expect(events.filter((e) => e.type === "step" && e.state === "succeeded").map((e) => (e as { step: string }).step)).toEqual(["a", "b", "c"]);
  });

  it("resumes from the first step that has no checkpoint and does not rerun finished steps", async () => {
    const { store, meta } = memoryStores();
    const calls: string[] = [];
    const mk = (fail: boolean) =>
      spec([
        step("a", [], async () => (calls.push("a"), enc("A"))),
        step("b", ["a"], async ({ inputs }) => {
          calls.push("b");
          if (fail) throw Object.assign(new Error("x"), { code: "corrupt" });
          return enc("B" + dec(inputs.a!));
        }),
      ]);
    const first = await runJob(mk(true), { store, meta });
    expect(first.state).toBe("failed");
    expect(first.error).toBe("corrupt");
    calls.length = 0;
    const second = await runJob(mk(false), { store, meta });
    expect(second.state).toBe("succeeded");
    expect(calls).toEqual(["b"]);
    expect(dec((await store.get("j1", "b"))!)).toBe("BA");
  });

  it("reruns a step marked succeeded whose blob is missing", async () => {
    const { store, meta } = memoryStores();
    const calls: string[] = [];
    const s = spec([step("a", [], async () => (calls.push("a"), enc("A")))]);
    await runJob(s, { store, meta });
    store.delete("j1", "a");
    calls.length = 0;
    await runJob(s, { store, meta });
    expect(calls).toEqual(["a"]);
  });

  it("writes the blob before it marks the step succeeded", async () => {
    const { store, meta } = memoryStores();
    const seen: string[] = [];
    const origPut = store.put.bind(store);
    store.put = async (j, s, d) => (seen.push("put"), origPut(j, s, d));
    const origSave = meta.save.bind(meta);
    meta.save = async (r) => {
      if (r.steps.a?.state === "succeeded") seen.push("mark");
      return origSave(r);
    };
    await runJob(spec([step("a", [])]), { store, meta });
    expect(seen.indexOf("put")).toBeLessThan(seen.indexOf("mark"));
  });

  it("retries a transient failure once with the degraded attempt number, but not a permanent one", async () => {
    const { store, meta } = memoryStores();
    const attempts: number[] = [];
    const flaky = step("a", [], async ({ attempt }) => {
      attempts.push(attempt);
      if (attempt === 1) throw Object.assign(new Error("lost"), { code: "gpu_lost" });
      return enc("ok");
    });
    expect((await runJob(spec([flaky]), { store, meta })).state).toBe("succeeded");
    expect(attempts).toEqual([1, 2]);

    const stores2 = memoryStores();
    const n: number[] = [];
    const oom = step("a", [], async ({ attempt }) => (n.push(attempt), Promise.reject(Object.assign(new Error("m"), { code: "oom" }))));
    const r = await runJob({ ...spec([oom]), id: "j2" }, stores2);
    expect(r.state).toBe("failed");
    expect(n).toEqual([1]);

    const stores3 = memoryStores();
    const m: number[] = [];
    const lost = step("a", [], async ({ attempt }) => (m.push(attempt), Promise.reject(Object.assign(new Error("l"), { code: "gpu_lost" }))));
    const r3 = await runJob({ ...spec([lost]), id: "j3" }, stores3);
    expect(r3.state).toBe("failed");
    expect(m).toEqual([1, 2]);
  });

  it("cancels: stops before the next step, aborts the running one and writes nothing afterwards", async () => {
    const { store, meta } = memoryStores();
    const ac = new AbortController();
    let sawAbort = false;
    const slow = step("a", [], ({ signal }) =>
      new Promise<Uint8Array>((resolve) => {
        queueMicrotask(() => ac.abort());
        signal.addEventListener("abort", () => {
          sawAbort = true;
          resolve(enc("late"));
        });
      }),
    );
    let bRan = false;
    const b = step("b", ["a"], async () => ((bRan = true), enc("B")));
    const rec = await runJob(spec([slow, b]), { store, meta, signal: ac.signal });
    expect(sawAbort).toBe(true);
    expect(rec.state).toBe("cancelled");
    expect(bRan).toBe(false);
    expect(await store.get("j1", "a")).toBeUndefined();
  });

  it("reports progress as a fraction of the whole job and coalesces bursts", async () => {
    const { store, meta } = memoryStores();
    const events: JobEvent[] = [];
    let t = 0;
    const s = step("a", [], async ({ progress }) => {
      for (let i = 1; i <= 100; i++) progress(i / 100);
      return enc("x");
    });
    await runJob(spec([s, step("b", ["a"])]), { store, meta, onEvent: (e) => events.push(e), now: () => (t += 1) });
    const p = events.filter((e) => e.type === "progress") as { overall: number }[];
    expect(p.length).toBeGreaterThan(0);
    expect(p.length).toBeLessThan(100);
    expect(p.every((e, i) => i === 0 || e.overall >= p[i - 1]!.overall)).toBe(true);
    expect(p.every((e) => e.overall >= 0 && e.overall <= 1)).toBe(true);
  });
});

describe("recoverInterrupted", () => {
  it("marks a running job interrupted when nobody holds its lock, and leaves the rest alone", async () => {
    const { meta } = memoryStores();
    await meta.save({ id: "a", kind: "hq3d", key: "k", state: "running", steps: {} });
    await meta.save({ id: "b", kind: "hq3d", key: "k", state: "running", steps: {} });
    await meta.save({ id: "c", kind: "hq3d", key: "k", state: "succeeded", steps: {} });
    const changed = await recoverInterrupted(meta, async (id) => id === "b");
    expect(changed).toEqual(["a"]);
    expect((await meta.load("a"))!.state).toBe("interrupted");
    expect((await meta.load("b"))!.state).toBe("running");
    expect((await meta.load("c"))!.state).toBe("succeeded");
  });
});
