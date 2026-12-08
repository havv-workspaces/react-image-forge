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
  it("parseDim rejects non-integers", () => {
    expect(parseDim("1e3")).toBeUndefined();
    expect(parseDim("-4")).toBeUndefined();
    expect(parseDim(" 12 ")).toBe(12);
  });
});
