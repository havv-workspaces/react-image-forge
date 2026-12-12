import { describe, expect, it } from "vitest";
import { resolveKeep } from "./formats";

describe("resolveKeep (save an edited picture in its own format)", () => {
  it("keeps every format the converter can write", () => {
    for (const f of ["jpeg", "png", "webp", "avif", "gif", "bmp", "ico", "tiff", "tga", "qoi", "pnm"]) expect(resolveKeep(f)).toBe(f);
  });
  it("falls back to PNG for pictures that cannot be written back (SVG) or are unknown", () => {
    expect(resolveKeep("svg")).toBe("png");
    expect(resolveKeep(undefined)).toBe("png");
    expect(resolveKeep("heic")).toBe("png");
  });
});
