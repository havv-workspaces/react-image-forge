import { describe, expect, it } from "vitest";
import { firstFrame, moveFrame, resizeFrame, type Frame } from "./frame";

const inside = (f: Frame, w: number, h: number) => f.x >= 0 && f.y >= 0 && f.x + f.side <= w && f.y + f.side <= h && f.side >= Math.min(64, w, h) && f.side <= Math.min(w, h);

describe("portrait frame", () => {
  it("starts centred in the upper third at 60 % of the shorter side", () => {
    expect(firstFrame(1000, 800)).toEqual({ x: 260, y: 27, side: 480 });
  });
  it("never leaves the picture and keeps a sensible size", () => {
    for (const [w, h] of [[1000, 800], [40, 400], [400, 40], [1, 1]] as const) {
      let f = firstFrame(w, h);
      expect(inside(f, w, h)).toBe(true);
      for (const [dx, dy] of [[-9999, 0], [9999, 9999], [0, -9999], [3.7, -2.2]] as const) {
        f = moveFrame(f, dx, dy, w, h);
        expect(inside(f, w, h)).toBe(true);
      }
      for (const side of [-5, 0, 10, 99999, 63.5]) {
        f = resizeFrame(f, side, w, h);
        expect(inside(f, w, h)).toBe(true);
      }
    }
  });
  it("resizes around its middle", () => {
    const f = resizeFrame({ x: 100, y: 100, side: 200 }, 100, 1000, 800);
    expect(f).toEqual({ x: 150, y: 150, side: 100 });
  });
});
