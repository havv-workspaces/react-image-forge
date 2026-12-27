import { describe, expect, it } from "vitest";
import { distanceToSet } from "./distance";

describe("distanceToSet", () => {
  it("measures straight and diagonal distance", () => {
    const s = new Uint8Array(25);
    s[12] = 1;
    const d = distanceToSet(s, 5, 5);
    expect(d[12]).toBe(0);
    expect(d[14]).toBeCloseTo(2);
    expect(d[0]).toBeCloseTo(Math.SQRT2 * 2);
  });
  it("is infinite when nothing is set", () => {
    expect(distanceToSet(new Uint8Array(4), 2, 2)[0]).toBe(Infinity);
  });
  it("handles a non-square picture", () => {
    const s = new Uint8Array(30);
    s[0] = 1;
    expect(distanceToSet(s, 10, 3)[29]).toBeCloseTo(Math.hypot(9, 2));
  });
});
