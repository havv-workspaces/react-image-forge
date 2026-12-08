import { describe, expect, it } from "vitest";
import { outputName } from "./names";

const name = (input: string, ext: string, taken = new Set<string>()) => outputName(input, ext, taken);

describe("outputName", () => {
  it("zip names are unique", () => {
    const taken = new Set<string>();
    expect(outputName("photo.jpg", "webp", taken)).toBe("photo.webp");
    expect(outputName("photo.jpg", "webp", taken)).toBe("photo (2).webp");
    expect(outputName("photo.jpg", "webp", taken)).toBe("photo (3).webp");
    expect(taken.size).toBe(3);
  });

  it("collisions are case-insensitive", () => {
    const taken = new Set<string>();
    expect(outputName("Photo.jpg", "webp", taken)).toBe("Photo.webp");
    expect(outputName("photo.JPG", "webp", taken)).toBe("photo (2).webp");
  });

  it("name without extension", () => {
    expect(name("README", "png")).toBe("README.png");
  });

  it("dotfile keeps name", () => {
    expect(name(".hidden.png", "jpg")).toBe(".hidden.jpg");
  });

  it("only replaces the last extension", () => {
    expect(name("archive.tar.png", "webp")).toBe("archive.tar.webp");
  });

  it("strips path traversal and directories", () => {
    expect(name("../../evil.png", "webp")).toBe("evil.webp");
    expect(name("C:\\Users\\me\\pic.png", "webp")).toBe("pic.webp");
    expect(name("a/b/c.png", "webp")).toBe("c.webp");
    expect(name("dir/", "webp")).toBe("image.webp");
  });

  it("removes control characters and reserved characters", () => {
    expect(name('a<b>c:d"e|f?g*h\u0001\u007f.png', "webp")).toBe("abcdefgh.webp");
  });

  it("trims dots and spaces", () => {
    expect(name("  spaced name .png", "webp")).toBe("spaced name.webp");
    expect(name("trail...png", "webp")).toBe("trail.webp");
  });

  it("falls back to image for empty or dot-only names", () => {
    expect(name("", "png")).toBe("image.png");
    expect(name("...", "png")).toBe("image.png");
    expect(name(".png", "webp")).toBe(".png.webp");
    expect(name("  .jpg", "webp")).toBe(".jpg.webp");
    expect(name("?*", "webp")).toBe("image.webp");
  });

  it("avoids Windows reserved names", () => {
    expect(name("CON.png", "webp")).toBe("CON (file).webp");
    expect(name("nul", "webp")).toBe("nul (file).webp");
    expect(name("com1.txt.png", "webp")).toBe("com1 (file).txt.webp");
    expect(name("console.png", "webp")).toBe("console.webp");
  });

  it("caps very long names at 120 code units", () => {
    const out = name("a".repeat(500) + ".png", "webp");
    expect(out).toBe("a".repeat(120) + ".webp");
  });

  it("does not cut a surrogate pair", () => {
    const base = "a".repeat(119) + "\u{1F600}" + "tail";
    const out = name(base + ".png", "webp");
    expect(out).toBe("a".repeat(119) + ".webp");
    expect(out.length).toBe(119 + 5);
  });

  it("keeps a whole pair that fits exactly", () => {
    const out = name("a".repeat(118) + "\u{1F600}" + "z.png", "webp");
    expect(out).toBe("a".repeat(118) + "\u{1F600}.webp");
  });

  it("numbers duplicates of long names within the cap", () => {
    const taken = new Set<string>();
    const long = "b".repeat(300) + ".png";
    outputName(long, "webp", taken);
    expect(outputName(long, "webp", taken)).toBe("b".repeat(120) + " (2).webp");
  });

  it("sanitises the extension argument", () => {
    expect(name("x.png", ".WebP")).toBe("x.WebP");
    expect(name("x.png", "we/bp")).toBe("x.webp");
  });

  it("10,000 identical names are fast and unique", () => {
    const taken = new Set<string>();
    const t0 = performance.now();
    const out = Array.from({ length: 10000 }, () => outputName("photo.jpg", "webp", taken));
    expect(performance.now() - t0).toBeLessThan(250);
    expect(new Set(out.map((o) => o.toLowerCase())).size).toBe(10000);
    expect(out[0]).toBe("photo.webp");
    expect(out[9999]).toBe("photo (10000).webp");
  });

  it("mixed-case duplicates stay unique and fast", () => {
    const taken = new Set<string>();
    const t0 = performance.now();
    const out: string[] = [];
    for (let i = 0; i < 2000; i++) {
      out.push(outputName("Photo.jpg", "webp", taken), outputName("photo.JPG", "webp", taken));
    }
    expect(performance.now() - t0).toBeLessThan(250);
    expect(new Set(out.map((o) => o.toLowerCase())).size).toBe(4000);
  });

  it("the counter is only a hint: externally added names are still avoided", () => {
    const taken = new Set<string>();
    expect(outputName("a.png", "webp", taken)).toBe("a.webp");
    expect(outputName("a.png", "webp", taken)).toBe("a (2).webp");
    taken.add("a (3).webp");
    expect(outputName("a.png", "webp", taken)).toBe("a (4).webp");
    const fresh = new Set<string>(["a.webp", "a (2).webp"]);
    expect(outputName("a.png", "webp", fresh)).toBe("a (3).webp");
  });
});
