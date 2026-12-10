import { describe, expect, it } from "vitest";
import { outputSize } from "./geometry";
import { sanitize } from "./recipe";

describe("outputSize", () => {
  it("is the source size without crop or rotation", () => {
    expect(outputSize(sanitize({}), 10, 8)).toMatchObject({ w: 10, h: 8, crop: { x: 0, y: 0, w: 10, h: 8 } });
  });
  it("swaps the sides for quarter turns of 90 and 270 only", () => {
    expect(outputSize(sanitize({ rotate: 90 }), 10, 8)).toMatchObject({ w: 8, h: 10 });
    expect(outputSize(sanitize({ rotate: 270 }), 10, 8)).toMatchObject({ w: 8, h: 10 });
    expect(outputSize(sanitize({ rotate: 180 }), 10, 8)).toMatchObject({ w: 10, h: 8 });
  });
  it("crops first and clamps like the core: inside the image, at least 1x1", () => {
    expect(outputSize(sanitize({ crop: { x: 2, y: 3, w: 4, h: 2 } }), 10, 8)).toMatchObject({ w: 4, h: 2 });
    expect(outputSize(sanitize({ crop: { x: 8, y: 6, w: 100, h: 100 } }), 10, 8)).toMatchObject({ w: 2, h: 2 });
    expect(outputSize(sanitize({ crop: { x: 500, y: 500, w: 0, h: 0 } }), 10, 8)).toMatchObject({ w: 1, h: 1, crop: { x: 9, y: 7, w: 1, h: 1 } });
    expect(outputSize(sanitize({ crop: { x: 0, y: 0, w: 6, h: 2 }, rotate: 90 }), 10, 8)).toMatchObject({ w: 2, h: 6 });
  });
});
