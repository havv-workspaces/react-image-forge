import { describe, expect, it } from "vitest";
import { coverageGaps, fitWithin, readJpegExif } from "./photoMeta";

describe("coverageGaps", () => {
  it("lists the stretches of the circle no camera looks from, widest first", () => {
    const az = [0, 40, 80, 120, 160, 200, 240, 280, 320];
    expect(coverageGaps(az, 60)).toEqual([]);
    const half = [0, 30, 60, 90, 120];
    expect(coverageGaps(half, 60)).toEqual([{ fromDeg: 120, toDeg: 360, spanDeg: 240 }]);
  });
  it("wraps around 360 and handles few cameras", () => {
    expect(coverageGaps([350, 10, 100, 190, 280], 100)).toEqual([]);
    expect(coverageGaps([], 60)).toEqual([{ fromDeg: 0, toDeg: 360, spanDeg: 360 }]);
    expect(coverageGaps([90], 60)).toEqual([{ fromDeg: 90, toDeg: 450, spanDeg: 360 }]);
  });
});

describe("fitWithin", () => {
  it("scales so the long side is at most the limit, never up, keeps the ratio", () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
});

function jpegWithExif(tags: { orientation?: number; focal35?: number; make?: string }): Uint8Array {
  // minimal little-endian TIFF inside an APP1 segment
  const entries: { tag: number; type: number; count: number; value: number }[] = [];
  if (tags.orientation) entries.push({ tag: 0x0112, type: 3, count: 1, value: tags.orientation });
  const exifEntries: typeof entries = [];
  if (tags.focal35) exifEntries.push({ tag: 0xa405, type: 3, count: 1, value: tags.focal35 });
  const tiff: number[] = [];
  const u16 = (v: number) => tiff.push(v & 255, v >> 8);
  const u32 = (v: number) => tiff.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255);
  tiff.push(0x49, 0x49, 42, 0);
  u32(8);
  const ifd0Count = entries.length + (exifEntries.length ? 1 : 0);
  u16(ifd0Count);
  const exifOffset = 8 + 2 + ifd0Count * 12 + 4;
  for (const e of entries) { u16(e.tag); u16(e.type); u32(e.count); u16(e.value); u16(0); }
  if (exifEntries.length) { u16(0x8769); u16(4); u32(1); u32(exifOffset); }
  u32(0);
  if (exifEntries.length) {
    u16(exifEntries.length);
    for (const e of exifEntries) { u16(e.tag); u16(e.type); u32(e.count); u16(e.value); u16(0); }
    u32(0);
  }
  const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = payload.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, ...payload, 0xff, 0xd9]);
}

describe("readJpegExif", () => {
  it("reads the orientation and the 35 mm focal length", () => {
    expect(readJpegExif(jpegWithExif({ orientation: 6, focal35: 26 }))).toEqual({ orientation: 6, focal35mm: 26 });
    expect(readJpegExif(jpegWithExif({ orientation: 3 }))).toEqual({ orientation: 3 });
  });
  it("returns nothing for a file without EXIF, a non-JPEG and truncated or hostile data", () => {
    expect(readJpegExif(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toEqual({});
    expect(readJpegExif(new Uint8Array([1, 2, 3]))).toEqual({});
    const good = jpegWithExif({ orientation: 6, focal35: 26 });
    for (let n = 0; n < good.length; n++) expect(() => readJpegExif(good.subarray(0, n))).not.toThrow();
  });
});
