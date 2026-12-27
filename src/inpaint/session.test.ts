import { describe, expect, it } from "vitest";
import type { Stroke } from "./mask";
import { editFrom, EditSession, type PatchEdit } from "./session";

const W = 8;
const picture = () => new Uint8ClampedArray(W * W * 4).map((_, i) => i % 251);
const stroke: Stroke = { tool: "brush", size: 2, points: [[1, 1]] };

/** An edit that paints a `w` x `w` square at (x, y) with `v`. */
function edit(s: EditSession, x: number, y: number, v: number, w = 4): PatchEdit {
  const before = new Uint8ClampedArray(w * w * 4);
  for (let r = 0; r < w; r++) before.set(s.rgba.subarray(((y + r) * W + x) * 4, ((y + r) * W + x + w) * 4), r * w * 4);
  return { x, y, w, h: w, before, after: new Uint8ClampedArray(w * w * 4).fill(v) };
}

describe("EditSession", () => {
  it("undoes and redoes two removals over the same area byte for byte", () => {
    const s = new EditSession(picture(), W, W);
    s.apply([edit(s, 0, 0, 10)]);
    s.apply([edit(s, 1, 1, 20)]);
    const final = s.rgba.slice();
    s.undo();
    s.undo();
    expect([...s.rgba]).toEqual([...picture()]);
    s.redo();
    s.redo();
    expect([...s.rgba]).toEqual([...final]);
  });
  it("gives the selection back when a removal is undone", () => {
    const s = new EditSession(picture(), W, W);
    s.addStroke(stroke);
    s.apply([edit(s, 0, 0, 10)]);
    expect(s.strokes).toEqual([]);
    s.undo();
    expect(s.strokes).toEqual([stroke]);
    s.redo();
    expect(s.strokes).toEqual([]);
  });
  it("forgets redo after a new stroke, and clearing the selection can be undone", () => {
    const s = new EditSession(picture(), W, W);
    s.addStroke(stroke);
    s.undo();
    expect(s.canRedo).toBe(true);
    s.addStroke(stroke);
    expect(s.canRedo).toBe(false);
    s.clearSelection();
    expect(s.strokes).toEqual([]);
    s.undo();
    expect(s.strokes).toEqual([stroke]);
  });
  it("keeps at most 20 steps", () => {
    const s = new EditSession(picture(), W, W);
    for (let i = 0; i < 21; i++) s.addStroke(stroke);
    let n = 0;
    while (s.canUndo) {
      s.undo();
      n++;
    }
    expect(n).toBe(20);
    expect(s.strokes).toHaveLength(1);
  });
  it("drops the oldest pictures first when over the byte budget, but keeps the newest", () => {
    const s = new EditSession(picture(), W, W, 100);
    s.apply([edit(s, 0, 0, 10)]);
    s.apply([edit(s, 4, 4, 20)]);
    s.undo();
    expect(s.canUndo).toBe(false);
  });
  it("marks as saved the version that was written, not the one shown when writing ended", () => {
    const s = new EditSession(picture(), W, W);
    s.apply([edit(s, 0, 0, 10)]);
    const written = s.revision;
    s.apply([edit(s, 4, 4, 20)]); // done while the file was still being encoded
    s.markSaved(written);
    expect(s.dirty).toBe(true);
  });
  it("is dirty while a removal has not been downloaded", () => {
    const s = new EditSession(picture(), W, W);
    s.addStroke(stroke);
    expect(s.dirty).toBe(false);
    s.apply([edit(s, 0, 0, 10)]);
    expect(s.dirty).toBe(true);
    s.markSaved();
    expect(s.dirty).toBe(false);
    s.undo(); // the picture differs from the saved file again, but is the original
    expect(s.dirty).toBe(false);
    s.redo();
    expect(s.dirty).toBe(false);
  });
});

describe("editFrom", () => {
  it("keeps only the changed rectangle, and only inside the picture", () => {
    const pic = new Uint8ClampedArray(3 * 2 * 4);
    const patch = { x: -1, y: -1, side: 5 };
    const painted = new Uint8ClampedArray(5 * 5 * 4);
    painted.fill(9, 0, 4); // outside the picture
    painted.fill(7, (1 * 5 + 2) * 4, (1 * 5 + 2) * 4 + 4); // picture pixel (1, 0)
    expect(editFrom(pic, 3, 2, patch, painted)).toEqual({ x: 1, y: 0, w: 1, h: 1, before: new Uint8ClampedArray(4), after: new Uint8ClampedArray(4).fill(7) });
  });
  it("is null when nothing changed", () => {
    expect(editFrom(new Uint8ClampedArray(16), 2, 2, { x: 0, y: 0, side: 2 }, new Uint8ClampedArray(16))).toBeNull();
  });
});
