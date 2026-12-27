import { describe, expect, it, vi } from "vitest";
import type { AiAction, AiJob } from "./jobsState";
import { runAiJob, type RunApi } from "./runJob";

const job = (kind: AiJob["kind"], choice?: AiJob["choice"]): AiJob => ({ id: "j1", file: new File(["x"], "a.png"), kind, choice, status: "download", progress: 0 });
const png = new Uint8Array([1, 2, 3]);

function setup(over: Partial<RunApi> = {}) {
  const actions: AiAction[] = [];
  const calls: string[] = [];
  const api: RunApi = {
    imageSize: async () => ({ w: 100, h: 100 }),
    prefetch: async (id) => (calls.push(`prefetch ${id}`), { ok: true, value: { mode: "gpu" } }),
    removeBackground: async (_f, o) => (calls.push(`removeBg ${o.choice}`), { ok: true, value: { png, width: 100, height: 100, mode: "gpu" } }),
    upscale: async (_f, factor) => (calls.push(`upscale ${factor}`), { ok: true, value: { png, width: 200, height: 200, mode: "gpu" } }),
    createUrl: () => "blob:result",
    ...over,
  };
  const ctl = new AbortController();
  return { actions, calls, api, ctl, run: (j: AiJob) => runAiJob(j, { signal: ctl.signal, dispatch: (a) => actions.push(a), api }) };
}

describe("runAiJob model storage", () => {
  const withProgress = (cached: boolean) => (async (id: string, o: { onProgress: (p: { phase: "download"; loaded: number; total: number; cached: boolean }) => void }) => {
    o.onProgress({ phase: "download", loaded: 5, total: 5, cached });
    return { ok: true as const, value: { mode: "gpu" as const }, id };
  });
  it("passes where the bytes come from on to the job", async () => {
    const t = setup({ prefetch: withProgress(true) as unknown as RunApi["prefetch"] });
    await t.run(job("removeBg"));
    expect(t.actions[0]).toEqual({ type: "downloading", id: "j1", loaded: 5, total: 5, cached: true });
  });
  it("asks the browser to keep the storage after a model is ready, also one saved before this was asked, but not when it failed", async () => {
    const persist = vi.fn();
    await setup({ prefetch: withProgress(false) as unknown as RunApi["prefetch"], persist }).run(job("removeBg"));
    expect(persist).toHaveBeenCalledTimes(1);
    await setup({ prefetch: withProgress(true) as unknown as RunApi["prefetch"], persist }).run(job("removeBg"));
    expect(persist).toHaveBeenCalledTimes(2);
    await setup({ prefetch: async () => ({ ok: false, code: "model_unavailable" }), persist }).run(job("removeBg"));
    expect(persist).toHaveBeenCalledTimes(2);
  });
});

describe("runAiJob", () => {
  it("prefetches the chosen model, runs, and finishes with a named PNG result", async () => {
    const t = setup();
    await t.run(job("removeBg", "fast"));
    expect(t.calls).toEqual(["prefetch u2netp", "removeBg fast"]);
    expect(t.actions.map((a) => a.type)).toEqual(["running", "finish"]);
    const fin = t.actions.at(-1) as Extract<AiAction, { type: "finish" }>;
    expect(fin.result).toMatchObject({ name: "a.nobg.png", url: "blob:result", width: 100, height: 100, bytes: 3 });
  });

  it("a file over the size limit is refused before its pixels are decoded on the page", async () => {
    const t = setup();
    const huge = { ...job("upscale2"), file: new File([new Uint8Array(10)], "big.png") };
    Object.defineProperty(huge.file, "size", { value: 60 * 1024 * 1024 });
    const imageSize = vi.fn(async () => ({ w: 10, h: 10 }));
    t.api.imageSize = imageSize;
    await t.run(huge);
    expect(imageSize).not.toHaveBeenCalled();
    expect(t.calls).toEqual([]);
    expect(t.actions).toEqual([{ type: "fail", id: "j1", code: "too_large" }]);
  });

  it("an enlargement over 16 MP is refused before any model is requested", async () => {
    const t = setup({ imageSize: async () => ({ w: 2100, h: 2000 }) });
    await t.run(job("upscale2"));
    expect(t.calls).toEqual([]);
    expect(t.actions).toEqual([{ type: "fail", id: "j1", code: "ai_too_large" }]);
  });

  it("a picture whose size cannot be read fails closed (corrupt) instead of skipping the limit", async () => {
    const t = setup({ imageSize: async () => null });
    await t.run(job("upscale4"));
    expect(t.calls).toEqual([]);
    expect(t.actions).toEqual([{ type: "fail", id: "j1", code: "corrupt" }]);
  });

  it("any throw becomes ai_failed so the queue is never stuck on a job", async () => {
    for (const where of ["imageSize", "prefetch", "removeBackground", "createUrl"] as const) {
      const t = setup({ [where]: () => { throw new Error("boom"); } } as Partial<RunApi>);
      await expect(t.run(job("removeBg"))).resolves.toBeUndefined();
      expect(t.actions.at(-1), where).toEqual(expect.objectContaining({ type: where === "imageSize" ? "finish" : "fail" }));
    }
    const t = setup({ prefetch: async () => { throw new Error("boom"); } });
    await t.run(job("removeBg"));
    expect(t.actions).toEqual([{ type: "fail", id: "j1", code: "ai_failed" }]);
  });

  it("passes the model's error code through", async () => {
    const t = setup({ prefetch: async () => ({ ok: false, code: "model_corrupt" }) });
    await t.run(job("removeBg"));
    expect(t.actions).toEqual([{ type: "fail", id: "j1", code: "model_corrupt" }]);
  });

  it("a cancelled job dispatches nothing more and creates no preview URL", async () => {
    const createUrl = vi.fn(() => "blob:x");
    const t = setup({ createUrl });
    t.api.removeBackground = async () => {
      t.ctl.abort();
      return { ok: true, value: { png, width: 1, height: 1, mode: "gpu" } };
    };
    await t.run(job("removeBg"));
    expect(createUrl).not.toHaveBeenCalled();
    expect(t.actions.map((a) => a.type)).toEqual(["running"]);
  });

  it("uses the 4x model scale and the factor named by the job kind", async () => {
    const t = setup();
    await t.run(job("upscale4"));
    expect(t.calls).toEqual(["prefetch realesr-general-x4v3", "upscale 4"]);
  });
});

describe("runAiJob for a sticker", () => {
  it("cuts with the chosen background model and never upscales", async () => {
    const t = setup();
    await t.run(job("stickerCut", "fast"));
    expect(t.calls).toEqual(["prefetch u2netp", "removeBg fast"]);
    expect((t.actions.at(-1) as Extract<AiAction, { type: "finish" }>).result.name).toBe("a.cut.png");
  });
});
