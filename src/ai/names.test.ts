import { describe, expect, it } from "vitest";
import { aiFileName, kindsOf, upscaleAllowed } from "./names";

describe("aiFileName", () => {
  it("names the cut-out and the enlargements next to the original", () => {
    expect(aiFileName("cat.jpg", "removeBg")).toBe("cat.nobg.png");
    expect(aiFileName("cat.jpg", "upscale2")).toBe("cat@2x.png");
    expect(aiFileName("cat.photo.webp", "upscale4")).toBe("cat.photo@4x.png");
  });
  it("copes with names without an extension, dotfiles and folders", () => {
    expect(aiFileName("cat", "removeBg")).toBe("cat.nobg.png");
    expect(aiFileName(".hidden.png", "upscale2")).toBe(".hidden@2x.png");
    expect(aiFileName("a/b\\c.png", "removeBg")).toBe("c.nobg.png");
  });
  it("never returns an empty base", () => {
    expect(aiFileName("", "removeBg")).toBe("image.nobg.png");
    expect(aiFileName(".png", "upscale2")).toBe("image@2x.png");
  });
});

describe("upscaleAllowed", () => {
  it("allows results up to 16 megapixels and refuses the rest", () => {
    expect(upscaleAllowed(2000, 2000, 2)).toBe(true); // 16 MP exactly
    expect(upscaleAllowed(2001, 2000, 2)).toBe(false);
    expect(upscaleAllowed(1000, 1000, 4)).toBe(true);
    expect(upscaleAllowed(1001, 1000, 4)).toBe(false);
  });
  it("allows an unknown size (the worker checks again)", () => {
    expect(upscaleAllowed(undefined, undefined, 4)).toBe(true);
  });
});

describe("kindsOf", () => {
  it("shows each tab only its own jobs, so a sticker cut never appears under Upscale", () => {
    expect(kindsOf("removeBg")).toEqual(["removeBg"]);
    expect(kindsOf("upscale")).toEqual(["upscale2", "upscale4"]);
  });
  it("names a sticker cut", () => {
    expect(aiFileName("cat.jpg", "stickerCut")).toBe("cat.cut.png");
  });
});
