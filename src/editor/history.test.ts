import { describe, expect, it } from "vitest";
import { History } from "./history";

describe("History", () => {
  const make = (start = 0) => {
    let now = 0;
    const h = new History<number>(start, { now: () => now, groupMs: 500 });
    return { h, tick: (ms: number) => (now += ms) };
  };

  it("undo and redo walk back and forth through the states", () => {
    const { h, tick } = make();
    h.record(1, "a");
    tick(1000);
    h.record(2, "b");
    expect(h.current).toBe(2);
    expect(h.canUndo).toBe(true);
    expect(h.undo()).toBe(1);
    expect(h.undo()).toBe(0);
    expect(h.canUndo).toBe(false);
    expect(h.undo()).toBe(0);
    expect(h.redo()).toBe(1);
    expect(h.redo()).toBe(2);
    expect(h.canRedo).toBe(false);
  });

  it("a drag of one control is one step: changes with the same key close together are merged", () => {
    const { h, tick } = make();
    for (let v = 1; v <= 10; v++) {
      h.record(v, "exposure");
      tick(50);
    }
    expect(h.current).toBe(10);
    expect(h.undo()).toBe(0);
    expect(h.canUndo).toBe(false);
  });

  it("another control, or a pause, starts a new step", () => {
    const { h, tick } = make();
    h.record(1, "exposure");
    tick(50);
    h.record(2, "contrast");
    tick(2000);
    h.record(3, "contrast");
    expect(h.undo()).toBe(2);
    expect(h.undo()).toBe(1);
    expect(h.undo()).toBe(0);
  });

  it("a new change after an undo drops the redo steps", () => {
    const { h, tick } = make();
    h.record(1, "a");
    tick(1000);
    h.record(2, "b");
    h.undo();
    tick(1000);
    h.record(9, "c");
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe(1);
  });

  it("recording the same value again adds nothing", () => {
    const { h } = make(5);
    h.record(5, "a");
    expect(h.canUndo).toBe(false);
  });

  it("is bounded", () => {
    const { h, tick } = make();
    for (let v = 1; v <= 500; v++) {
      h.record(v, `k${v}`);
      tick(1000);
    }
    let steps = 0;
    while (h.canUndo) {
      h.undo();
      steps++;
    }
    expect(steps).toBeLessThanOrEqual(100);
  });

  it("reset starts again from a state with no history", () => {
    const { h, tick } = make();
    h.record(1, "a");
    tick(1000);
    h.reset(7);
    expect(h.current).toBe(7);
    expect(h.canUndo || h.canRedo).toBe(false);
  });

  it("states are compared by value, so an object with the same content is no step", () => {
    const h = new History<{ x: number }>({ x: 1 });
    h.record({ x: 1 }, "a");
    expect(h.canUndo).toBe(false);
  });
});
