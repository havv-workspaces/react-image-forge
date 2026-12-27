import { describe, expect, it } from "vitest";
import { Gesture } from "./gesture";

function setup() {
  const pinches: { dx: number; dy: number; factor: number; x: number; y: number }[] = [];
  const g = new Gesture(
    () => ({ tool: "brush", size: 10 }),
    (x, y) => [x / 2, y / 2],
    (p) => pinches.push(p),
  );
  return { g, pinches };
}

describe("Gesture", () => {
  it("turns one pointer into a stroke in picture coordinates", () => {
    const { g } = setup();
    g.down(1, 10, 20);
    g.move(1, 30, 40);
    expect(g.current?.points).toHaveLength(2);
    expect(g.up(1)).toEqual({ tool: "brush", size: 10, points: [[5, 10], [15, 20]] });
    expect(g.current).toBeNull();
  });
  it("drops the open stroke when a second finger lands, and pinches instead", () => {
    const { g, pinches } = setup();
    g.down(1, 0, 0);
    g.move(1, 5, 5);
    g.down(2, 100, 0);
    expect(g.current).toBeNull();
    g.move(2, 200, 0);
    expect(pinches.at(-1)!.factor).toBeGreaterThan(1);
    expect(g.up(2)).toBeNull();
    g.move(1, 50, 50); // the finger left over does not draw
    expect(g.current).toBeNull();
    expect(g.up(1)).toBeNull();
    g.down(3, 10, 10);
    expect(g.up(3)).not.toBeNull(); // a new touch draws again
  });
  it("pinches but does not draw while drawing is blocked", () => {
    const pinches: number[] = [];
    const g = new Gesture(
      () => ({ tool: "brush", size: 10 }),
      (x, y) => [x, y],
      (p) => pinches.push(p.factor),
      () => false,
    );
    g.down(1, 0, 0);
    expect(g.current).toBeNull();
    g.down(2, 100, 0);
    g.move(2, 200, 0);
    expect(pinches.at(-1)).toBeGreaterThan(1);
    expect(g.up(1)).toBeNull();
    expect(g.up(2)).toBeNull();
  });
  it("forgets everything on cancel", () => {
    const { g } = setup();
    g.down(1, 0, 0);
    g.cancel();
    expect(g.up(1)).toBeNull();
  });
  it("ignores pointers that never went down", () => {
    const { g } = setup();
    g.move(9, 1, 1);
    expect(g.up(9)).toBeNull();
  });
});
