import { describe, expect, it } from "vitest";
import { mix } from "./compose";

const original = new Uint8ClampedArray([10, 20, 30, 40, 0, 0, 0, 255]);
const styled = new Uint8ClampedArray([110, 220, 230, 255, 200, 100, 50, 0]);

describe("mix", () => {
  it("is the original at 0, the result at 1, and always keeps the original's alpha", () => {
    expect([...mix(original, styled, 0)]).toEqual([...original]);
    expect([...mix(original, styled, 1)]).toEqual([110, 220, 230, 40, 200, 100, 50, 255]);
  });
  it("is halfway in between", () => {
    expect([...mix(original, styled, 0.5).subarray(0, 4)]).toEqual([60, 120, 130, 40]);
  });
});
