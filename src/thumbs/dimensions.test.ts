import { describe, expect, it } from "vitest";
import { MAX_THUMB_PIXELS, peekDimensions, planThumb } from "./dimensions";

const u32be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16be = (n: number) => [(n >> 8) & 255, n & 255];
const u16le = (n: number) => [n & 255, (n >> 8) & 255];
const u32le = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

const png = (w: number, h: number) => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...u32be(13), ...ascii("IHDR"), ...u32be(w), ...u32be(h), 8, 6, 0, 0, 0]);
const gif = (w: number, h: number) => new Uint8Array([...ascii("GIF89a"), ...u16le(w), ...u16le(h), 0, 0, 0]);
const bmp = (w: number, h: number) => {
  const b = new Uint8Array(30);
  b.set(ascii("BM"), 0);
  b.set(u32le(40), 14);
  b.set(u32le(w), 18);
  b.set(u32le(h >>> 0), 22);
  return b;
};
const jpeg = (w: number, h: number, padding = 0) =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe1, ...u16be(padding + 2), ...new Array(padding).fill(0), 0xff, 0xc2, ...u16be(11), 8, ...u16be(h), ...u16be(w), 3, 1, 0x22, 0]);
const webpVp8x = (w: number, h: number) => {
  const b = new Uint8Array(32);
  b.set(ascii("RIFF"), 0);
  b.set(ascii("WEBP"), 8);
  b.set(ascii("VP8X"), 12);
  b.set([(w - 1) & 255, ((w - 1) >> 8) & 255, ((w - 1) >> 16) & 255], 24);
  b.set([(h - 1) & 255, ((h - 1) >> 8) & 255, ((h - 1) >> 16) & 255], 27);
  return b;
};
const webpVp8 = (w: number, h: number) => {
  const b = new Uint8Array(32);
  b.set(ascii("RIFF"), 0);
  b.set(ascii("WEBP"), 8);
  b.set(ascii("VP8 "), 12);
  b.set([0x9d, 0x01, 0x2a], 23);
  b.set(u16le(w), 26);
  b.set(u16le(h), 28);
  return b;
};
const webpVp8l = (w: number, h: number) => {
  const b = new Uint8Array(32);
  b.set(ascii("RIFF"), 0);
  b.set(ascii("WEBP"), 8);
  b.set(ascii("VP8L"), 12);
  b[20] = 0x2f;
  const bits = (w - 1) | ((h - 1) << 14);
  b.set(u32le(bits), 21);
  return b;
};

describe("peekDimensions", () => {
  it("reads PNG, GIF and BMP headers", () => {
    expect(peekDimensions(png(30000, 20000))).toEqual({ width: 30000, height: 20000 });
    expect(peekDimensions(gif(320, 200))).toEqual({ width: 320, height: 200 });
    expect(peekDimensions(bmp(640, 480))).toEqual({ width: 640, height: 480 });
    expect(peekDimensions(bmp(640, -480))).toEqual({ width: 640, height: 480 });
  });
  it("reads the three WebP flavours", () => {
    expect(peekDimensions(webpVp8x(4000, 3000))).toEqual({ width: 4000, height: 3000 });
    expect(peekDimensions(webpVp8(800, 600))).toEqual({ width: 800, height: 600 });
    expect(peekDimensions(webpVp8l(1234, 567))).toEqual({ width: 1234, height: 567 });
  });
  it("finds the JPEG frame header after other segments", () => {
    expect(peekDimensions(jpeg(6000, 4000))).toEqual({ width: 6000, height: 4000 });
    expect(peekDimensions(jpeg(6000, 4000, 60_000))).toEqual({ width: 6000, height: 4000 });
  });
  it("returns null for anything it cannot read", () => {
    expect(peekDimensions(new Uint8Array(0))).toBeNull();
    expect(peekDimensions(new Uint8Array([137, 80, 78, 71]))).toBeNull();
    expect(peekDimensions(new Uint8Array(64).fill(7))).toBeNull();
    expect(peekDimensions(jpeg(10, 10).subarray(0, 12))).toBeNull();
  });
});

describe("planThumb", () => {
  it("scales so the short side is the target and crops the long side to twice that", () => {
    expect(planThumb(400, 100, 96)).toEqual({ resize: { width: 384, height: 96 }, out: { width: 192, height: 96 } });
    expect(planThumb(100, 400, 96)).toEqual({ resize: { width: 96, height: 384 }, out: { width: 96, height: 192 } });
    expect(planThumb(20000, 1000, 96)).toEqual({ resize: { width: 1920, height: 96 }, out: { width: 192, height: 96 } });
  });
  it("never upscales and never produces a zero side", () => {
    expect(planThumb(40, 30, 96)).toEqual({ resize: null, out: { width: 40, height: 30 } });
    expect(planThumb(5000, 2, 96)).toEqual({ resize: null, out: { width: 192, height: 2 } });
  });
});

describe("limits", () => {
  it("matches the 50 MP rule of the converter", () => {
    expect(MAX_THUMB_PIXELS).toBe(50_000_000);
  });
});
