import { describe, expect, it } from "vitest";
import { flipRows } from "./pixels";

describe("flipRows", () => {
  it("reverses the row order of RGBA data (GL reads bottom-up) without touching pixels", () => {
    const px = new Uint8Array([1, 1, 1, 1, 2, 2, 2, 2, /* row 2 */ 3, 3, 3, 3, 4, 4, 4, 4]);
    expect([...flipRows(px, 2, 2)]).toEqual([3, 3, 3, 3, 4, 4, 4, 4, 1, 1, 1, 1, 2, 2, 2, 2]);
  });
  it("is its own inverse and does not mutate the input", () => {
    const px = Uint8Array.from({ length: 3 * 3 * 4 }, (_, i) => i);
    const copy = px.slice();
    expect([...flipRows(flipRows(px, 3, 3), 3, 3)]).toEqual([...copy]);
    expect([...px]).toEqual([...copy]);
  });
  it("rejects a buffer that does not match the size", () => {
    expect(() => flipRows(new Uint8Array(7), 1, 2)).toThrow("bad_size");
  });
});

import { unpremultiply } from "./pixels";

describe("unpremultiply", () => {
  it("restores the colour of half-covered edge pixels (MSAA over a transparent clear) and leaves opaque and empty ones alone", () => {
    const px = new Uint8Array([100, 50, 20, 128, /* opaque */ 10, 20, 30, 255, /* empty */ 0, 0, 0, 0]);
    unpremultiply(px);
    expect([...px.subarray(0, 4)]).toEqual([199, 100, 40, 128]);
    expect([...px.subarray(4)]).toEqual([10, 20, 30, 255, 0, 0, 0, 0]);
  });
  it("never overflows a channel", () => {
    const px = new Uint8Array([255, 255, 255, 10]);
    unpremultiply(px);
    expect([...px]).toEqual([255, 255, 255, 10]);
  });
});
