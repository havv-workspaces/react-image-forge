import { describe, expect, it, vi } from "vitest";
import { removeBackground, upscale, type JobDeps, type WasmApi } from "./jobs";
import type { BackgroundModel } from "./models";

const image = (w: number, h: number, alpha = 255) => {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.set([i % 251, (i * 3) % 241, 90, alpha], i * 4);
  return { rgba, width: w, height: h };
};

/** A wasm stand-in that records its calls and does the obvious thing. */
function fakeWasm(): WasmApi & { calls: string[]; maskArgs: unknown[][]; stitched: { tile: unknown; len: number }[] } {
  const calls: string[] = [];
  const maskArgs: unknown[][] = [];
  const stitched: { tile: unknown; len: number }[] = [];
  return {
    calls,
    maskArgs,
    stitched,
    applyMask: (...a: unknown[]) => {
      calls.push("applyMask");
      maskArgs.push(a);
      return new Uint8Array(a[1] as number * (a[2] as number) * 4);
    },
    tilePlan: (w, h, tile, overlap) => {
      calls.push("tilePlan");
      const out = [];
      for (let y = 0; y < h; y += tile) for (let x = 0; x < w; x += tile) {
        const cw = Math.min(tile, w - x), ch = Math.min(tile, h - y);
        out.push({ x, y, w: cw, h: ch, padL: Math.min(overlap, x), padT: Math.min(overlap, y), padR: Math.min(overlap, w - x - cw), padB: Math.min(overlap, h - y - ch) });
      }
      return out;
    },
    Stitcher: class {
      constructor(public w: number, public h: number, public src: number, public dst: number) {
        calls.push(`stitcher ${w}x${h} ${src}->${dst}`);
      }
      add(rgba: Uint8Array, tile: unknown) {
        stitched.push({ tile, len: rgba.length });
      }
      finish() {
        return new Uint8Array(this.w * this.h * 4);
      }
    },
    convertRgba: (_rgba, w, h) => {
      calls.push(`png ${w}x${h}`);
      return new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    },
  };
}

const spec: Pick<BackgroundModel, "id" | "size" | "mean" | "std" | "post"> = { id: "isnet-general-use", size: 4, mean: [0.5, 0.5, 0.5], std: [1, 1, 1], post: "min-max" };

function deps(img: ReturnType<typeof image>, run: JobDeps["runModel"]): JobDeps & { wasm: ReturnType<typeof fakeWasm>; progress: number[] } {
  const wasm = fakeWasm();
  const progress: number[] = [];
  return {
    wasm,
    progress,
    decode: async () => img,
    resize: (rgba, w, h, tw, th) => {
      expect([w, h]).toEqual([img.width, img.height]);
      return new Uint8ClampedArray(tw * th * 4).fill(128).map((v, i) => (i % 4 === 3 ? 255 : v));
    },
    runModel: run,
    onProgress: (p) => progress.push(p),
  };
}

describe("removeBackground", () => {
  it("feeds the model a normalised size x size tensor and turns its output into the alpha of the full image", async () => {
    const img = image(10, 6);
    const run = vi.fn(async (_id: string, data: Float32Array, dims: number[]) => ({ data: new Float32Array(16).map((_, i) => (i < 8 ? 0 : 1)), dims: [1, 1, 4, 4], seen: { len: data.length, dims } }));
    const d = deps(img, run as unknown as JobDeps["runModel"]);
    const out = await removeBackground(d, new Blob(), spec, 2);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]![0]).toBe("isnet-general-use");
    expect(run.mock.calls[0]![1]).toHaveLength(3 * 4 * 4);
    expect(run.mock.calls[0]![2]).toEqual([1, 3, 4, 4]);
    // 128/255 normalised with mean .5 std 1
    expect(run.mock.calls[0]![1]![0]).toBeCloseTo(128 / 255 - 0.5, 5);
    const [rgba, w, h, mask, mw, mh, feather] = d.wasm.maskArgs[0]!;
    expect([w, h, mw, mh, feather]).toEqual([10, 6, 4, 4, 2]);
    expect((rgba as Uint8Array).length).toBe(10 * 6 * 4);
    expect(Array.from(mask as Uint8Array)).toEqual([...new Array(8).fill(0), ...new Array(8).fill(255)]);
    expect(out).toMatchObject({ width: 10, height: 6 });
    expect(out.png).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    expect(d.progress.at(-1)).toBe(1);
  });

  it("refuses a picture over the pixel limit before decoding it into a tensor", async () => {
    const d = deps(image(2, 2), vi.fn());
    d.decode = async () => ({ rgba: new Uint8ClampedArray(4), width: 5000, height: 5000 });
    await expect(removeBackground(d, new Blob(), spec, 0)).rejects.toThrow("ai_too_large");
  });

  it("a model that returns the wrong number of values is a model error, not a crash", async () => {
    const d = deps(image(4, 4), (async () => ({ data: new Float32Array(3), dims: [1, 1, 1, 3] })) as unknown as JobDeps["runModel"]);
    await expect(removeBackground(d, new Blob(), spec, 0)).rejects.toThrow("ai_failed");
  });
});

describe("upscale", () => {
  const nearest4 = (async (_id: string, data: Float32Array, dims: number[]) => {
    const [, , h, w] = dims as [number, number, number, number];
    const out = new Float32Array(3 * h * 4 * w * 4);
    return { data: out, dims: [1, 3, h * 4, w * 4], len: data.length };
  }) as unknown as JobDeps["runModel"];

  it("plans 256 px tiles with 16 px overlap, runs each padded tile and stitches at the model scale for 4x", async () => {
    const d = deps(image(40, 30), nearest4);
    const model = { id: "realesr-general-x4v3" as const, scale: 4 as const, tile: 16, overlap: 4 };
    const out = await upscale(d, new Blob(), model, 4);
    expect(d.wasm.calls).toContain("stitcher 160x120 4->4");
    expect(d.wasm.stitched).toHaveLength(6); // 3 x 2 tiles of 16
    expect(out).toMatchObject({ width: 160, height: 120 });
    expect(d.progress.at(-1)).toBe(1);
    // progress never goes backwards
    expect([...d.progress]).toEqual([...d.progress].sort((a, b) => a - b));
  });

  it("2x uses the 4x model and averages down while stitching", async () => {
    const d = deps(image(40, 30), nearest4);
    await upscale(d, new Blob(), { id: "realesr-general-x4v3", scale: 4, tile: 16, overlap: 4 }, 2);
    expect(d.wasm.calls).toContain("stitcher 80x60 4->2");
  });

  it("an image with transparency gets its alpha back by upsampling the original alpha plane", async () => {
    const img = image(8, 8, 100);
    const d = deps(img, nearest4);
    await upscale(d, new Blob(), { id: "realesr-general-x4v3", scale: 4, tile: 16, overlap: 4 }, 2);
    expect(d.wasm.calls).toContain("applyMask");
    const [, w, h, mask, mw, mh, feather] = d.wasm.maskArgs[0]!;
    expect([w, h, mw, mh, feather]).toEqual([16, 16, 8, 8, 0]);
    expect(Array.from(mask as Uint8Array)).toEqual(new Array(64).fill(100));
  });

  it("an opaque image skips the alpha step", async () => {
    const d = deps(image(8, 8), nearest4);
    await upscale(d, new Blob(), { id: "realesr-general-x4v3", scale: 4, tile: 16, overlap: 4 }, 2);
    expect(d.wasm.calls).not.toContain("applyMask");
  });

  it("refuses an output over 16 MP before any tile is run", async () => {
    const run = vi.fn();
    const d = deps(image(2, 2), run as unknown as JobDeps["runModel"]);
    d.decode = async () => ({ rgba: new Uint8ClampedArray(4), width: 2100, height: 2100 });
    await expect(upscale(d, new Blob(), { id: "realesr-general-x4v3", scale: 4, tile: 256, overlap: 16 }, 2)).rejects.toThrow("ai_too_large");
    expect(run).not.toHaveBeenCalled();
  });

  it("a tile whose output has the wrong size is a model error", async () => {
    const d = deps(image(16, 16), (async () => ({ data: new Float32Array(10), dims: [1, 3, 1, 1] })) as unknown as JobDeps["runModel"]);
    await expect(upscale(d, new Blob(), { id: "realesr-general-x4v3", scale: 4, tile: 16, overlap: 4 }, 4)).rejects.toThrow("ai_failed");
  });

  it("stops between tiles when cancelled", async () => {
    const ctl = new AbortController();
    const d = deps(image(40, 30), (async (...a: Parameters<JobDeps["runModel"]>) => {
      ctl.abort();
      return nearest4(...a);
    }) as JobDeps["runModel"]);
    d.signal = ctl.signal;
    await expect(upscale(d, new Blob(), { id: "realesr-general-x4v3", scale: 4, tile: 16, overlap: 4 }, 4)).rejects.toThrow("aborted");
    expect(d.wasm.stitched.length).toBeLessThan(6);
  });
});
