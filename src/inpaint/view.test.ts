import { describe, expect, it } from "vitest";
import { fit, pan, toImage, zoomAt } from "./view";

describe("view", () => {
  it("fits the picture inside the box, centred, never enlarging a small one", () => {
    expect(fit(2000, 1000, 500, 500)).toEqual({ scale: 0.25, tx: 0, ty: 125 });
    expect(fit(100, 100, 500, 300)).toEqual({ scale: 1, tx: 200, ty: 100 });
  });
  it("keeps the point under the pointer while zooming", () => {
    for (const scale of [0.25, 1, 3]) {
      const v = { scale, tx: 10, ty: -20 };
      const [x, y] = toImage(v, 120, 80);
      const [x2, y2] = toImage(zoomAt(v, 120, 80, 2, 0.1), 120, 80);
      expect(x2).toBeCloseTo(x, 6);
      expect(y2).toBeCloseTo(y, 6);
    }
  });
  it("stays between the fitting scale and 8", () => {
    expect(zoomAt({ scale: 4, tx: 0, ty: 0 }, 0, 0, 100, 0.25).scale).toBe(8);
    expect(zoomAt({ scale: 1, tx: 0, ty: 0 }, 0, 0, 0.001, 0.25).scale).toBe(0.25);
  });
  it("pans", () => {
    expect(pan({ scale: 2, tx: 1, ty: 2 }, 3, 4)).toEqual({ scale: 2, tx: 4, ty: 6 });
  });
});
