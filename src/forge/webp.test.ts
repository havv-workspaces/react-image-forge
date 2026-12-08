import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetWebpCacheForTests, detectLossyWebp, encodeWebpLossy } from "./webp";

interface Stub {
  instances: { width: number; height: number; convertToBlob: ReturnType<typeof vi.fn>; putImageData: ReturnType<typeof vi.fn> }[];
}

function installCanvas(blobType: string | (() => Promise<Blob>)): Stub {
  const stub: Stub = { instances: [] };
  class FakeCanvas {
    width: number;
    height: number;
    putImageData = vi.fn();
    convertToBlob = vi.fn(async (_o: unknown) =>
      typeof blobType === "function" ? blobType() : new Blob([new Uint8Array([1])], { type: blobType }),
    );
    constructor(w: number, h: number) {
      this.width = w;
      this.height = h;
      stub.instances.push(this);
    }
    getContext() {
      return { putImageData: this.putImageData };
    }
  }
  vi.stubGlobal("OffscreenCanvas", FakeCanvas);
  return stub;
}

const img = { width: 2, height: 3, data: new Uint8ClampedArray(24) } as unknown as ImageData;

beforeEach(() => __resetWebpCacheForTests());
afterEach(() => vi.unstubAllGlobals());

describe("detectLossyWebp", () => {
  it("is false when blob.type is image/png", async () => {
    installCanvas("image/png");
    expect(await detectLossyWebp()).toBe(false);
  });

  it("is true when blob.type is image/webp", async () => {
    const s = installCanvas("image/webp");
    expect(await detectLossyWebp()).toBe(true);
    expect(s.instances[0].convertToBlob).toHaveBeenCalledWith({ type: "image/webp", quality: 0.8 });
  });

  it("is false when OffscreenCanvas is missing", async () => {
    vi.stubGlobal("OffscreenCanvas", undefined);
    expect(await detectLossyWebp()).toBe(false);
  });

  it("is false when convertToBlob throws", async () => {
    installCanvas(async () => {
      throw new Error("boom");
    });
    expect(await detectLossyWebp()).toBe(false);
  });

  it("caches its answer", async () => {
    const s = installCanvas("image/webp");
    await detectLossyWebp();
    await detectLossyWebp();
    expect(s.instances).toHaveLength(1);
  });

  it("shares one probe between concurrent callers", async () => {
    const s = installCanvas("image/webp");
    const [a, b] = await Promise.all([detectLossyWebp(), detectLossyWebp()]);
    expect([a, b]).toEqual([true, true]);
    expect(s.instances).toHaveLength(1);
  });
});

describe("encodeWebpLossy", () => {
  it("returns null when blob.type is not image/webp", async () => {
    installCanvas("image/png");
    expect(await encodeWebpLossy(img, 80)).toBeNull();
  });

  it("returns the blob when type is image/webp", async () => {
    installCanvas("image/webp");
    const b = await encodeWebpLossy(img, 80);
    expect(b?.type).toBe("image/webp");
  });

  it("returns null when convertToBlob throws", async () => {
    installCanvas(async () => {
      throw new Error("boom");
    });
    expect(await encodeWebpLossy(img, 80)).toBeNull();
  });

  it("passes quality/100 and clamps", async () => {
    const s = installCanvas("image/webp");
    await encodeWebpLossy(img, 55);
    await encodeWebpLossy(img, 0);
    await encodeWebpLossy(img, 150);
    const q = s.instances.map((i) => i.convertToBlob.mock.calls[0][0].quality);
    expect(q).toEqual([0.55, 0.01, 1]);
  });

  it("releases the canvas backing store after use", async () => {
    const s = installCanvas("image/webp");
    await encodeWebpLossy(img, 80);
    expect(s.instances[0].putImageData).toHaveBeenCalledWith(img, 0, 0);
    expect(s.instances[0].width).toBe(0);
    expect(s.instances[0].height).toBe(0);
  });

  it("releases the probe canvas too", async () => {
    const s = installCanvas("image/webp");
    await detectLossyWebp();
    expect(s.instances[0].width).toBe(0);
  });
});
