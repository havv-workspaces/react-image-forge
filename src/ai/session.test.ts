import { describe, expect, it, vi } from "vitest";
import { SessionCache, type OrtLike } from "./session";
import type { Runtime } from "./ort-runtime";

const runtime: Runtime = { bundle: "jspi", providers: ["webgpu", "wasm"], mode: "gpu", threads: 4 };

function fakeOrt(behaviour: { failRuns?: number } = {}) {
  let created = 0;
  let released = 0;
  let failures = behaviour.failRuns ?? 0;
  const ort: OrtLike = {
    env: { wasm: { wasmPaths: "", numThreads: 0 } },
    Tensor: class {
      constructor(public type: string, public data: Float32Array, public dims: number[]) {}
    } as unknown as OrtLike["Tensor"],
    InferenceSession: {
      async create(_bytes, opts) {
        created++;
        return {
          inputNames: ["in"],
          outputNames: ["out"],
          async run(feeds: Record<string, { data: Float32Array; dims: number[] }>) {
            if (failures-- > 0) throw new Error("GPUDevice was lost");
            const x = feeds.in!;
            return { out: { data: Float32Array.from(x.data, (v) => v + 1), dims: x.dims } };
          },
          async release() {
            released++;
          },
          opts,
        } as never;
      },
    },
  };
  return { ort, counts: () => ({ created, released }) };
}

describe("SessionCache", () => {
  it("creates a session once per model and reuses it", async () => {
    const { ort, counts } = fakeOrt();
    const load = vi.fn(async () => new ArrayBuffer(8));
    const cache = new SessionCache(ort, runtime, load);
    const a = await cache.run("m", new Float32Array([1, 2]), [1, 2]);
    const b = await cache.run("m", new Float32Array([5]), [1, 1]);
    expect(Array.from(a.data)).toEqual([2, 3]);
    expect(Array.from(b.data)).toEqual([6]);
    expect(counts().created).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("sets the runtime: self-hosted wasm path, threads, provider order", async () => {
    const { ort } = fakeOrt();
    const cache = new SessionCache(ort, runtime, async () => new ArrayBuffer(8));
    await cache.run("m", new Float32Array(1), [1]);
    expect(ort.env.wasm.wasmPaths).toBe("/ort/");
    expect(ort.env.wasm.numThreads).toBe(4);
  });

  it("a failed run (GPU device lost) drops the session; the next job builds a new one", async () => {
    const { ort, counts } = fakeOrt({ failRuns: 1 });
    const cache = new SessionCache(ort, runtime, async () => new ArrayBuffer(8));
    await expect(cache.run("m", new Float32Array(1), [1])).rejects.toThrow("ai_failed");
    expect(counts()).toEqual({ created: 1, released: 1 });
    const ok = await cache.run("m", new Float32Array([1]), [1]);
    expect(Array.from(ok.data)).toEqual([2]);
    expect(counts().created).toBe(2);
  });

  it("errors from loading the model keep their code and leave nothing cached", async () => {
    const { ort } = fakeOrt();
    const load = vi.fn().mockRejectedValueOnce(new Error("model_corrupt")).mockResolvedValue(new ArrayBuffer(8));
    const cache = new SessionCache(ort, runtime, load);
    await expect(cache.run("m", new Float32Array(1), [1])).rejects.toThrow("model_corrupt");
    await expect(cache.run("m", new Float32Array(1), [1])).resolves.toBeDefined();
  });

  it("concurrent first runs share one load", async () => {
    const { ort, counts } = fakeOrt();
    const load = vi.fn(async () => new ArrayBuffer(8));
    const cache = new SessionCache(ort, runtime, load);
    await Promise.all([cache.run("m", new Float32Array(1), [1]), cache.run("m", new Float32Array(1), [1])]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(counts().created).toBe(1);
  });

  it("keeps one session per exclusive group: switching background models releases the other one", async () => {
    const { ort, counts } = fakeOrt();
    const cache = new SessionCache(ort, runtime, async () => new ArrayBuffer(8), [["big", "small"]]);
    await cache.run("big", new Float32Array(1), [1]);
    await cache.run("small", new Float32Array(1), [1]);
    expect(counts()).toEqual({ created: 2, released: 1 });
    await cache.run("other", new Float32Array(1), [1]); // not in the group: nothing is released
    expect(counts()).toEqual({ created: 3, released: 1 });
    await cache.run("big", new Float32Array(1), [1]); // coming back builds it again, releasing "small"
    expect(counts()).toEqual({ created: 4, released: 2 });
  });

  it("warm creates the session ahead of the first run", async () => {
    const { ort, counts } = fakeOrt();
    const load = vi.fn(async () => new ArrayBuffer(8));
    const cache = new SessionCache(ort, runtime, load);
    await cache.warm("m");
    expect(counts().created).toBe(1);
    await cache.run("m", new Float32Array(1), [1]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("dispose releases every session", async () => {
    const { ort, counts } = fakeOrt();
    const cache = new SessionCache(ort, runtime, async () => new ArrayBuffer(8));
    await cache.run("a", new Float32Array(1), [1]);
    await cache.run("b", new Float32Array(1), [1]);
    await cache.dispose();
    expect(counts().released).toBe(2);
  });
});
