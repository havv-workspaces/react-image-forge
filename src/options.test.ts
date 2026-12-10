import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, parseDim, toConvertOptions } from "./options";

describe("toConvertOptions", () => {
  it("omits resize unless enabled and valid", () => {
    expect(toConvertOptions(DEFAULT_OPTIONS, "png")).toEqual({ target: "png", quality: 80, svgWidth: 1024 });
    const ui = { ...DEFAULT_OPTIONS, resize: true, maxWidth: "800", maxHeight: "abc" };
    expect(toConvertOptions(ui, "jpeg")).toEqual({ target: "jpeg", quality: 80, svgWidth: 1024, maxWidth: 800 });
  });
  it("clamps svg width to 16..16384 and falls back to 1024", () => {
    expect(toConvertOptions({ ...DEFAULT_OPTIONS, svgWidth: "5" }, "png").svgWidth).toBe(16);
    expect(toConvertOptions({ ...DEFAULT_OPTIONS, svgWidth: "99999" }, "png").svgWidth).toBe(16384);
    expect(toConvertOptions({ ...DEFAULT_OPTIONS, svgWidth: "" }, "png").svgWidth).toBe(1024);
  });
  it("target size (KB) applies only to jpeg and webp, as bytes", () => {
    const ui = { ...DEFAULT_OPTIONS, targetKb: "20" };
    expect(toConvertOptions(ui, "jpeg").targetBytes).toBe(20 * 1024);
    expect(toConvertOptions(ui, "webp").targetBytes).toBe(20 * 1024);
    expect(toConvertOptions(ui, "png").targetBytes).toBeUndefined();
    expect(toConvertOptions({ ...ui, targetKb: "" }, "jpeg").targetBytes).toBeUndefined();
    expect(toConvertOptions({ ...ui, targetKb: "abc" }, "jpeg").targetBytes).toBeUndefined();
    expect(toConvertOptions({ ...ui, targetKb: "0" }, "jpeg").targetBytes).toBe(1024);
    expect(toConvertOptions({ ...ui, targetKb: "999999999" }, "jpeg").targetBytes).toBe(100_000 * 1024);
  });
  it("parseDim rejects non-integers", () => {
    expect(parseDim("1e3")).toBeUndefined();
    expect(parseDim("-4")).toBeUndefined();
    expect(parseDim(" 12 ")).toBe(12);
  });
});
