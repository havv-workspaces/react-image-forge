import { describe, expect, it } from "vitest";
import { rasterise, selects, type Stroke } from "./mask";

const sum = (a: Uint8Array) => a.reduce((n, v) => n + v, 0);
const stroke = (tool: Stroke["tool"], points: [number, number][], size = 1): Stroke => ({ tool, size, points });
const square: [number, number][] = [[2, 2], [10, 2], [10, 10], [2, 10]];

describe("rasterise", () => {
  it("is safe with a tap and with a lasso that leaves the picture", () => {
    expect(sum(rasterise([stroke("lasso", [[5, 5]])], 20, 20))).toBe(0);
    const m = rasterise([stroke("lasso", [[-10, -10], [10, -10], [10, 10], [-10, 10]])], 20, 20);
    expect(m[0]).toBe(1);
    expect(m[15 * 20 + 15]).toBe(0);
    expect(sum(m)).toBe(100);
  });
  it("fills the inside of a lasso, closing it itself", () => {
    const m = rasterise([stroke("lasso", square)], 20, 20);
    expect(sum(m)).toBe(64);
    expect(m[2 * 20 + 2]).toBe(1);
    expect(m[10 * 20 + 10]).toBe(0);
  });
  it("draws a dot for one brush point and a capsule for a line", () => {
    const dot = rasterise([stroke("brush", [[10, 10]], 6)], 20, 20);
    expect(dot[10 * 20 + 10]).toBe(1);
    expect(dot[10 * 20 + 15]).toBe(0);
    const line = rasterise([stroke("brush", [[4, 10], [16, 10]], 4)], 20, 20);
    expect(line[10 * 20 + 10]).toBe(1);
    expect(line[13 * 20 + 10]).toBe(0);
  });
  it("lets later strokes win: erase after brush clears, brush after erase fills", () => {
    const paint = stroke("brush", [[10, 10]], 8);
    const wipe = stroke("erase", [[10, 10]], 8);
    expect(sum(rasterise([paint, wipe], 20, 20))).toBe(0);
    expect(sum(rasterise([wipe, paint], 20, 20))).toBeGreaterThan(30);
  });
});

describe("selects", () => {
  it("is false for a stroke that marks no pixel of the picture", () => {
    expect(selects(stroke("lasso", [[5, 5]]), 20, 20)).toBe(false); // a tap
    expect(selects(stroke("brush", [[100, 100]], 6), 20, 20)).toBe(false); // outside
    expect(selects(stroke("brush", [[5, 5]], 6), 20, 20)).toBe(true);
    expect(selects(stroke("lasso", square), 20, 20)).toBe(true);
  });
});
