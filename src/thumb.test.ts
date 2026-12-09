import { describe, expect, it } from "vitest";
import { thumbnailable } from "./thumb";

const MIB = 1024 * 1024;

describe("thumbnailable", () => {
  it("accepts natively decodable formats up to the 50 MB input limit", () => {
    for (const src of ["png", "jpeg", "webp", "gif", "bmp", "avif"]) expect(thumbnailable({ size: MIB }, src)).toBe(true);
    expect(thumbnailable({ size: 50 * MIB }, "png")).toBe(true);
    expect(thumbnailable({ size: 8 * MIB + 1 }, "png")).toBe(true);
  });
  it("rejects svg, formats browsers cannot show, unknown sources and big files", () => {
    for (const src of ["svg", "tiff", "tga", "qoi", "pnm", "ico"]) expect(thumbnailable({ size: MIB }, src)).toBe(false);
    expect(thumbnailable({ size: MIB }, undefined)).toBe(false);
    expect(thumbnailable({ size: 50 * MIB + 1 }, "png")).toBe(false);
  });
});
