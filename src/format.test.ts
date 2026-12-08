import { describe, expect, it } from "vitest";
import { fmtBytes, pctChange } from "./format";

describe("format helpers", () => {
  it("formats sizes", () => {
    expect(fmtBytes(512)).toBe("512 B");
    expect(fmtBytes(1536)).toBe("1.5 KB");
    expect(fmtBytes(300 * 1024)).toBe("300 KB");
    expect(fmtBytes(3.2 * 1024 * 1024)).toBe("3.2 MB");
  });
  it("computes percent change", () => {
    expect(pctChange(1000, 400)).toBe(-60);
    expect(pctChange(1000, 1120)).toBe(12);
    expect(pctChange(0, 5)).toBe(0);
  });
});
