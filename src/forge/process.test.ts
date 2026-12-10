import { describe, expect, it, vi } from "vitest";
import { avifFits, isAvif, mapError, processFile, type ProcessEnv, type WasmApi } from "./process";

const MARKER = "SECRET_MARKER_f00d";

function bytes(...n: number[]) {
  return new Uint8Array(n).buffer as ArrayBuffer;
}

function makeWasm(over: Partial<WasmApi> = {}): WasmApi {
  return {
    formats: () => [
      { name: "jpeg", mime: "image/jpeg", extension: "jpg", read: true, write: true },
      { name: "webp", mime: "image/webp", extension: "webp", read: true, write: true },
      { name: "png", mime: "image/png", extension: "png", read: true, write: true },
      { name: "avif", mime: "image/avif", extension: "avif", read: false, write: false },
    ],
    probe: () => ({ format: "png", width: 2, height: 2, animated: false }),
    convert: () => new Uint8Array([1, 2, 3]),
    prepare: () => ({ width: 1, height: 1, rgba: new Uint8Array([0, 0, 0, 255]) }),
    convertRgba: () => new Uint8Array([9, 9]),
    prepareRgba: (_r, w, h) => ({ width: w, height: h, rgba: new Uint8Array([4, 4, 4, 255]) }),
    convertToTarget: () => ({ bytes: new Uint8Array([5, 5]), quality: 70, reached: true }),
    ...over,
  };
}

function makeEnv(over: Partial<ProcessEnv> = {}): ProcessEnv {
  return {
    createImageBitmap: vi.fn(async () => ({ width: 1, height: 1, close: vi.fn() })) as never,
    OffscreenCanvas: class {
      constructor(public width: number, public height: number) {}
      getContext() {
        return {
          drawImage: vi.fn(),
          getImageData: () => ({ width: 1, height: 1, data: new Uint8ClampedArray([1, 2, 3, 4]) }),
        };
      }
    } as never,
    ImageData: class {
      constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
    } as never,
    detectLossyWebp: async () => true,
    encodeWebpLossy: vi.fn(async () => new Blob([new Uint8Array([7, 7, 7])], { type: "image/webp" })),
    ...over,
  };
}

const jpegToPng = { target: "png", quality: 80 };

describe("processFile", () => {
  it("wasm path returns bytes with mime and extension from formats()", async () => {
    const r = await processFile(makeWasm(), bytes(1), { target: "jpg", quality: 80 }, makeEnv());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(new Uint8Array(r.bytes)).toEqual(new Uint8Array([1, 2, 3]));
      expect(r.mime).toBe("image/jpeg");
      expect(r.extension).toBe("jpg");
      expect(r.notice).toBeUndefined();
    }
  });

  it("reports srcFormat from probe on wasm and lossy paths, and avif for browser decode", async () => {
    const wasmR = await processFile(makeWasm(), bytes(1), jpegToPng, makeEnv());
    expect(wasmR.ok && wasmR.srcFormat).toBe("png");
    const lossy = await processFile(makeWasm(), bytes(1), { target: "webp", quality: 80 }, makeEnv());
    expect(lossy.ok && lossy.srcFormat).toBe("png");
    const avifHead = new Uint8Array(32);
    avifHead.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66], 0);
    const av = await processFile(makeWasm(), avifHead.buffer as ArrayBuffer, jpegToPng, makeEnv());
    expect(av.ok && av.srcFormat).toBe("avif");
  });

  it("webp_lossy path uses prepare + encodeWebpLossy", async () => {
    const env = makeEnv();
    const wasm = makeWasm();
    const convert = vi.spyOn(wasm, "convert");
    const r = await processFile(wasm, bytes(1), { target: "webp", quality: 80 }, env);
    expect(env.encodeWebpLossy).toHaveBeenCalledOnce();
    expect(convert).not.toHaveBeenCalled();
    expect(r.ok && r.mime).toBe("image/webp");
    expect(r.ok && new Uint8Array(r.bytes)).toEqual(new Uint8Array([7, 7, 7]));
    expect(r.ok && r.notice).toBeUndefined();
  });

  it("webp_lossy null result falls back to lossless with notice", async () => {
    const env = makeEnv({ encodeWebpLossy: vi.fn(async () => null) });
    const r = await processFile(makeWasm(), bytes(1), { target: "webp", quality: 80 }, env);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.notice).toBe("webp_lossless_fallback");
      expect(new Uint8Array(r.bytes)).toEqual(new Uint8Array([1, 2, 3]));
    }
  });

  it("webp quality 100 or unsupported browser stays on wasm", async () => {
    const env = makeEnv({ detectLossyWebp: async () => false });
    const r = await processFile(makeWasm(), bytes(1), { target: "webp", quality: 80 }, env);
    expect(env.encodeWebpLossy).not.toHaveBeenCalled();
    expect(r.ok && r.notice).toBeUndefined();
    const env2 = makeEnv();
    await processFile(makeWasm(), bytes(1), { target: "webp", quality: 100 }, env2);
    expect(env2.encodeWebpLossy).not.toHaveBeenCalled();
  });

  it("AVIF input is decoded by the browser and encoded with convertRgba, skipping probe", async () => {
    const wasm = makeWasm();
    const probe = vi.spyOn(wasm, "probe");
    const rgba = vi.spyOn(wasm, "convertRgba");
    const env = makeEnv();
    const ftyp = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0, 0, 0, 0]).buffer;
    const r = await processFile(wasm, ftyp, jpegToPng, env);
    expect(probe).not.toHaveBeenCalled();
    expect(env.createImageBitmap).toHaveBeenCalledOnce();
    expect(rgba).toHaveBeenCalledOnce();
    expect(r.ok && new Uint8Array(r.bytes)).toEqual(new Uint8Array([9, 9]));
  });

  it("AVIF bitmap above the pixel cap is refused as too_many_pixels", async () => {
    const close = vi.fn();
    const env = makeEnv({
      createImageBitmap: vi.fn(async () => ({ width: 10_000, height: 10_000, close })) as never,
    });
    const ftyp = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0, 0, 0, 0]).buffer;
    const r = await processFile(makeWasm(), ftyp, jpegToPng, env);
    expect(r).toEqual({ ok: false, code: "too_many_pixels" });
    expect(close).toHaveBeenCalled();
  });

  it("animated probe sets first_frame_only", async () => {
    const wasm = makeWasm({ probe: () => ({ format: "gif", width: 1, height: 1, animated: true }) });
    const r = await processFile(wasm, bytes(1), jpegToPng, makeEnv());
    expect(r.ok && r.notice).toBe("first_frame_only");
  });

  it("wasm error code in message becomes that code", async () => {
    const wasm = makeWasm({
      convert: () => {
        throw new Error("too_many_pixels");
      },
    });
    expect(await processFile(wasm, bytes(1), jpegToPng, makeEnv())).toEqual({ ok: false, code: "too_many_pixels" });
  });

  it("unknown thrown error maps to corrupt and never echoes text", async () => {
    const wasm = makeWasm({
      probe: () => {
        throw new Error(`boom ${MARKER}`);
      },
    });
    const r = await processFile(wasm, bytes(1), jpegToPng, makeEnv());
    expect(r).toEqual({ ok: false, code: "corrupt" });
    expect(JSON.stringify(r)).not.toContain(MARKER);
  });
});

describe("avifFits", () => {
  it("allows up to 16 MP and refuses above, judged after the resize box", () => {
    expect(avifFits(4000, 4000)).toBe(true);
    expect(avifFits(4001, 4000)).toBe(false);
    expect(avifFits(8000, 6000, 4000, 4000)).toBe(true); // fits 4000x3000 = 12 MP
    expect(avifFits(8000, 6000, 8000, undefined)).toBe(false);
    expect(avifFits(100_000, 100_000, 100, 100)).toBe(true);
  });
  it("survives fractional, NaN and infinite box values instead of throwing", () => {
    expect(avifFits(4000, 3000, 800.5, 600.5)).toBe(true);
    expect(avifFits(4000, 3000, Number.NaN, undefined)).toBe(true);
    expect(avifFits(8000, 6000, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)).toBe(false);
    expect(avifFits(4000.7, 4000.2)).toBe(true);
  });
  it("takes the smaller of both orientations (EXIF may swap the sides)", () => {
    expect(avifFits(5000, 3000, 3000, 5000)).toBe(true);
  });
});

describe("AVIF output through the lazily loaded package", () => {
  const png = { target: "avif", quality: 70 };
  const lazy = (over: Partial<ProcessEnv> = {}) =>
    makeEnv({ encodeAvif: vi.fn(async () => new Uint8Array([0xa, 0xf])), ...over });

  it("prepares in the main package and encodes in the AVIF package", async () => {
    const wasm = makeWasm();
    const convert = vi.spyOn(wasm, "convert");
    const prepare = vi.spyOn(wasm, "prepare");
    const env = lazy();
    const r = await processFile(wasm, bytes(1), png, env);
    expect(convert).not.toHaveBeenCalled();
    expect(prepare).toHaveBeenCalledOnce();
    expect(env.encodeAvif).toHaveBeenCalledWith(new Uint8Array([0, 0, 0, 255]), 1, 1, 70);
    expect(r.ok && r.mime).toBe("image/avif");
    expect(r.ok && new Uint8Array(r.bytes)).toEqual(new Uint8Array([0xa, 0xf]));
    expect(r.ok && r.srcFormat).toBe("png");
  });

  it("AVIF input is decoded by the browser, resized by prepareRgba, then encoded by the package", async () => {
    const wasm = makeWasm();
    const prep = vi.spyOn(wasm, "prepareRgba");
    const rgba = vi.spyOn(wasm, "convertRgba");
    const env = lazy();
    const ftyp = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0, 0, 0, 0]).buffer;
    const r = await processFile(wasm, ftyp, png, env);
    expect(prep).toHaveBeenCalledOnce();
    expect(rgba).not.toHaveBeenCalled();
    expect(env.encodeAvif).toHaveBeenCalledOnce();
    expect(r.ok && r.srcFormat).toBe("avif");
  });

  it("without the package the main package still does the work (older releases)", async () => {
    const wasm = makeWasm();
    const convert = vi.spyOn(wasm, "convert");
    const r = await processFile(wasm, bytes(1), png, makeEnv());
    expect(convert).toHaveBeenCalledOnce();
    expect(r.ok).toBe(true);
  });

  it("other targets never touch the AVIF package", async () => {
    const env = lazy();
    await processFile(makeWasm(), bytes(1), { target: "png", quality: 80 }, env);
    expect(env.encodeAvif).not.toHaveBeenCalled();
  });

  it("a package that cannot be loaded (offline before first use) is a clear error, not a hang", async () => {
    const env = lazy({
      encodeAvif: vi.fn(async () => {
        throw new Error("avif_unavailable");
      }),
    });
    expect(await processFile(makeWasm(), bytes(1), png, env)).toEqual({ ok: false, code: "avif_unavailable" });
  });

  it("an AVIF input that is too large for AVIF output is refused before any pixel is read back", async () => {
    const getImageData = vi.fn();
    const env = lazy({
      createImageBitmap: vi.fn(async () => ({ width: 5000, height: 5000, close: vi.fn() })) as never,
      OffscreenCanvas: class {
        getContext() {
          return { drawImage: vi.fn(), getImageData };
        }
      } as never,
    });
    const ftyp = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0, 0, 0, 0]).buffer;
    expect(await processFile(makeWasm(), ftyp, png, env)).toEqual({ ok: false, code: "encode_failed" });
    expect(getImageData).not.toHaveBeenCalled();
  });

  it("an image that is too large for AVIF is refused before it is decoded", async () => {
    const wasm = makeWasm({ probe: () => ({ format: "png", width: 5000, height: 5000, animated: false }) });
    const prepare = vi.spyOn(wasm, "prepare");
    const env = lazy();
    expect(await processFile(wasm, bytes(1), png, env)).toEqual({ ok: false, code: "encode_failed" });
    expect(prepare).not.toHaveBeenCalled();
    expect(env.encodeAvif).not.toHaveBeenCalled();
  });
});

describe("edit recipe", () => {
  const recipe = { v: 1 as const, crop: null, rotate: 90 as const, flipH: false, flipV: false, exposure: 1, contrast: 0, saturation: 0, temperature: 0, curve: [] };

  it("is handed to the wasm package with the other options (raster input)", async () => {
    const wasm = makeWasm();
    const spy = vi.spyOn(wasm, "convert");
    await processFile(wasm, bytes(1), { target: "png", quality: 80, recipe }, makeEnv());
    expect(spy.mock.calls[0]![1]).toMatchObject({ recipe });
  });

  it("is handed to prepare on the lossy WebP path and to prepareRgba for AVIF input", async () => {
    const wasm = makeWasm();
    const prep = vi.spyOn(wasm, "prepare");
    await processFile(wasm, bytes(1), { target: "webp", quality: 80, recipe }, makeEnv());
    expect(prep.mock.calls[0]![1]).toMatchObject({ recipe });
    const prepRgba = vi.spyOn(wasm, "prepareRgba");
    const ftyp = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0, 0, 0, 0]).buffer;
    await processFile(wasm, ftyp, { target: "avif", quality: 80, recipe }, makeEnv({ encodeAvif: vi.fn(async () => new Uint8Array([1])) }));
    expect(prepRgba.mock.calls[0]![3]).toMatchObject({ recipe });
  });

  it("is left out of the options when there is none", async () => {
    const wasm = makeWasm();
    const spy = vi.spyOn(wasm, "convert");
    await processFile(wasm, bytes(1), { target: "png", quality: 80 }, makeEnv());
    expect(spy.mock.calls[0]![1]).not.toHaveProperty("recipe");
  });

  it("a crop is judged by its own size for the AVIF cap, not the size of the whole picture", async () => {
    const big = makeWasm({ probe: () => ({ format: "png", width: 5000, height: 5000, animated: false }) });
    const env = makeEnv({ encodeAvif: vi.fn(async () => new Uint8Array([1])) });
    expect(await processFile(big, bytes(1), { target: "avif", quality: 80 }, env)).toEqual({ ok: false, code: "encode_failed" });
    const cropped = { ...recipe, rotate: 0 as const, exposure: 0, crop: { x: 0, y: 0, w: 1000, h: 1000 } };
    const r = await processFile(big, bytes(1), { target: "avif", quality: 80, recipe: cropped }, env);
    expect(r.ok).toBe(true);
  });
});

describe("target size", () => {
  const png = { target: "jpeg", quality: 80, targetBytes: 2000 };

  it("jpeg uses wasm.convertToTarget with the byte budget and ignores quality", async () => {
    const wasm = makeWasm();
    const spy = vi.spyOn(wasm, "convertToTarget");
    const r = await processFile(wasm, bytes(1), png, makeEnv());
    expect(spy).toHaveBeenCalledOnce();
    expect(spy.mock.calls[0][2]).toBe(2000);
    expect(r.ok && new Uint8Array(r.bytes)).toEqual(new Uint8Array([5, 5]));
    expect(r.ok && r.notice).toBeUndefined();
    expect(r.ok && r.mime).toBe("image/jpeg");
  });

  it("unreached jpeg target adds notice target_unreachable", async () => {
    const wasm = makeWasm({ convertToTarget: () => ({ bytes: new Uint8Array([1]), quality: 1, reached: false }) });
    const r = await processFile(wasm, bytes(1), png, makeEnv());
    expect(r.ok && r.notice).toBe("target_unreachable");
  });

  it("webp target searches the browser lossy encoder, at most 8 encodes", async () => {
    const sizes: number[] = [];
    const env = makeEnv({
      encodeWebpLossy: vi.fn(async (_img: ImageData, q: number) => {
        sizes.push(q);
        return new Blob([new Uint8Array(q * 10)], { type: "image/webp" });
      }),
    });
    const r = await processFile(makeWasm(), bytes(1), { target: "webp", quality: 80, targetBytes: 500 }, env);
    expect(r.ok && r.bytes.byteLength).toBe(500);
    expect(sizes.length).toBeLessThanOrEqual(8);
    expect(r.ok && r.notice).toBeUndefined();
  });

  it("webp target too small returns the smallest result with target_unreachable", async () => {
    const env = makeEnv({
      encodeWebpLossy: vi.fn(async (_i: ImageData, q: number) => new Blob([new Uint8Array(q * 10)], { type: "image/webp" })),
    });
    const r = await processFile(makeWasm(), bytes(1), { target: "webp", quality: 80, targetBytes: 5 }, env);
    expect(r.ok && r.bytes.byteLength).toBe(10);
    expect(r.ok && r.notice).toBe("target_unreachable");
  });

  it("webp target without a lossy encoder falls back to lossless, not target_unreachable", async () => {
    const env = makeEnv({ detectLossyWebp: async () => false });
    const r = await processFile(makeWasm(), bytes(1), { target: "webp", quality: 80, targetBytes: 500 }, env);
    expect(r.ok && r.notice).not.toBe("target_unreachable");
    expect(r.ok && new Uint8Array(r.bytes)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("jpeg from AVIF searches convertRgba (convertToTarget takes encoded bytes)", async () => {
    const wasm = makeWasm({ convertRgba: (_r, _w, _h, o) => new Uint8Array((o.quality ?? 0) * 10) });
    const spy = vi.spyOn(wasm, "convertToTarget");
    const ftyp = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0, 0, 0, 0]).buffer;
    const r = await processFile(wasm, ftyp, { target: "jpeg", quality: 80, targetBytes: 300 }, makeEnv());
    expect(spy).not.toHaveBeenCalled();
    expect(r.ok && r.bytes.byteLength).toBe(300);
  });

  it("targetBytes on a non-jpeg/webp target is ignored", async () => {
    const wasm = makeWasm();
    const spy = vi.spyOn(wasm, "convertToTarget");
    const r = await processFile(wasm, bytes(1), { target: "png", quality: 80, targetBytes: 10 }, makeEnv());
    expect(spy).not.toHaveBeenCalled();
    expect(r.ok && new Uint8Array(r.bytes)).toEqual(new Uint8Array([1, 2, 3]));
  });
});

describe("mapError", () => {
  it.each([
    [new Error("too_large"), "too_large"],
    [new Error("too_many_pixels"), "too_many_pixels"],
    [new Error("unknown_format"), "unknown_format"],
    [new Error("unsupported"), "unsupported"],
    [new Error("corrupt"), "corrupt"],
    [new Error("encode_failed"), "encode_failed"],
    [new Error("bad_options"), "bad_options"],
    [new Error("avif_unavailable"), "avif_unavailable"],
    [new RangeError("WebAssembly.Memory(): could not allocate memory"), "worker_oom"],
    [new Error("Out of memory"), "worker_oom"],
    [new Error("Aborted(OOM)"), "worker_oom"],
    [new WebAssembly.RuntimeError("unreachable"), "worker_oom"],
    [new WebAssembly.RuntimeError("divide by zero"), "worker_crashed"],
    [new Error(MARKER), "corrupt"],
    ["a string", "corrupt"],
    [undefined, "corrupt"],
  ])("%s => %s", (e, code) => {
    expect(mapError(e)).toBe(code);
  });
});

describe("mapError by input size", () => {
  const MiB = 1024 * 1024;
  it("small input: unreachable/RangeError => worker_crashed", () => {
    expect(mapError(new WebAssembly.RuntimeError("unreachable"), 1 * MiB)).toBe("worker_crashed");
    expect(mapError(new RangeError("Invalid array length"), 1 * MiB)).toBe("worker_crashed");
  });
  it("big input: => worker_oom", () => {
    expect(mapError(new WebAssembly.RuntimeError("unreachable"), 8 * MiB)).toBe("worker_oom");
    expect(mapError(new RangeError("x"), 9 * MiB)).toBe("worker_oom");
  });
});

describe("isAvif", () => {
  const ftyp = (size: number, major: string, ...compat: string[]) => {
    const body = [major, "\0\0\0\0", ...compat].join("");
    const out = new Uint8Array(Math.max(8 + body.length, 16));
    out.set([(size >>> 24) & 255, (size >>> 16) & 255, (size >>> 8) & 255, size & 255]);
    out.set([0x66, 0x74, 0x79, 0x70], 4);
    for (let i = 0; i < body.length; i++) out[8 + i] = body.charCodeAt(i);
    return out.buffer as ArrayBuffer;
  };
  it("accepts avif/avis major brands", () => {
    expect(isAvif(ftyp(16, "avif"))).toBe(true);
    expect(isAvif(ftyp(16, "avis"))).toBe(true);
  });
  it("accepts mif1/miaf major with avif compatible brand", () => {
    expect(isAvif(ftyp(24, "mif1", "miaf", "avif"))).toBe(true);
    expect(isAvif(ftyp(24, "miaf", "mif1", "avis"))).toBe(true);
  });
  it("rejects HEIC and other brands without avif", () => {
    expect(isAvif(ftyp(24, "heic", "mif1", "heix"))).toBe(false);
    expect(isAvif(ftyp(16, "mif1"))).toBe(false);
  });
  it("handles truncated boxes and huge sizes", () => {
    expect(isAvif(new Uint8Array([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x61]).buffer as ArrayBuffer)).toBe(false);
    expect(isAvif(new ArrayBuffer(0))).toBe(false);
    expect(isAvif(ftyp(0xffffffff, "mif1", "avif"))).toBe(true);
    expect(isAvif(ftyp(0xffffffff, "mif1", "heic"))).toBe(false);
    expect(isAvif(ftyp(0, "mif1", "avif"))).toBe(true);
  });
  it("does not read compatible brands past the declared box", () => {
    expect(isAvif(ftyp(16, "mif1", "avif"))).toBe(false);
  });
});
