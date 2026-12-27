import { describe, expect, it } from "vitest";
import { encodeSticker, failAs } from "./encode";
import { PRESETS } from "./presets";

const sized = (n: number) => new Blob([new Uint8Array(n)]);
const fail = async (): Promise<Blob> => {
  throw new Error("unexpected");
};

describe("encodeSticker", () => {
  it("uses the best quality that fits", async () => {
    const r = await encodeSticker({ lossy: async (q) => sized(q * 2000), lossless: fail, png: fail }, PRESETS.whatsapp);
    expect(r.blob.size).toBe(100_000);
    expect(r.overLimit).toBe(false);
  });
  it("says so when nothing fits", async () => {
    expect((await encodeSticker({ lossy: async () => sized(200_000), lossless: fail, png: fail }, PRESETS.whatsapp)).overLimit).toBe(true);
  });
  it("falls back to lossless when the browser has no WebP encoder", async () => {
    const r = await encodeSticker({ lossy: async () => null, lossless: async () => sized(300_000), png: fail }, PRESETS.whatsapp);
    expect(r).toMatchObject({ overLimit: true });
    expect(r.blob.size).toBe(300_000);
  });
  it("PNG presets have no limit", async () => {
    expect((await encodeSticker({ lossy: fail, lossless: fail, png: async () => sized(9e6) }, PRESETS.facebook)).overLimit).toBe(false);
  });
});

describe("failAs", () => {
  it("replaces whatever a step throws with a fixed code", async () => {
    await expect(failAs("encode_failed", async () => Promise.reject(new TypeError("Failed to fetch")))).rejects.toThrow("encode_failed");
    expect(await failAs("encode_failed", async () => 7)).toBe(7);
  });
});
