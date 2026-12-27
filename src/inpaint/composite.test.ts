import { describe, expect, it } from "vitest";
import { blend } from "./composite";

const S = 20;
const before = new Uint8ClampedArray(S * S * 4).map((_, i) => (i % 4 === 3 ? (i % 251) : 40));
const painted = new Uint8ClampedArray(S * S * 4).fill(200);
const hole = new Uint8Array(S * S).map((_, i) => (i % S >= 5 && i % S < 15 && i >= 5 * S && i < 15 * S ? 1 : 0));

describe("blend", () => {
  const out = blend(before, painted, hole, S);
  it("changes nothing outside the hole, and never the alpha", () => {
    for (let i = 0; i < S * S; i++) {
      expect(out[i * 4 + 3]).toBe(before[i * 4 + 3]);
      if (!hole[i]) for (let c = 0; c < 3; c++) expect(out[i * 4 + c]).toBe(before[i * 4 + c]);
    }
  });
  it("is fully painted in the middle and soft at the edge", () => {
    expect(out[(10 * S + 10) * 4]).toBe(200);
    const edge = out[(10 * S + 5) * 4]!;
    expect(edge).toBeGreaterThan(40);
    expect(edge).toBeLessThan(200);
  });
  it("leaves the input untouched", () => {
    expect(before[(10 * S + 10) * 4]).toBe(40);
  });
});
