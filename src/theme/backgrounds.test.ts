import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { backgroundUrls, parseManifest, VARIANT_COUNT } from "./backgrounds";
import { THEMES } from "./themes";

// The logic (checking the manifest, choosing and remembering a variant) is tested in react-shared; here only how this
// app configures it.
describe("this app's background kit", () => {
  const entry = (theme: string, n: number) => ({ n, avif: `${theme}-${n}.0123abcd.avif`, webp: `${theme}-${n}.0123abcd.webp` });
  it("knows exactly the four scenes and serves pictures from /backgrounds", () => {
    const m = parseManifest(Object.fromEntries([...THEMES, "light", "other"].map((t) => [t, [entry(t, 1)]])));
    expect(Object.keys(m).sort()).toEqual([...THEMES].sort());
    expect(backgroundUrls(m, "terminal", 1)).toEqual({ avif: "/backgrounds/terminal-1.0123abcd.avif", webp: "/backgrounds/terminal-1.0123abcd.webp" });
  });
  it("has a bounded number of variants", () => {
    expect(VARIANT_COUNT).toBeGreaterThanOrEqual(1);
    expect(VARIANT_COUNT).toBeLessThanOrEqual(8);
  });
});

describe("background.css", () => {
  const css = fs.readFileSync("src/theme/background.css", "utf8");
  it("keeps the theme colour in its own property, so a browser that cannot read image-set() still shows it", () => {
    expect(css).toMatch(/background-color:\s*var\(--bg\)/);
    expect(css).not.toMatch(/background:[^;]*var\(--bg-art/); // the shorthand would be dropped with the picture
    expect(css).toMatch(/background-image:\s*var\(--bg-art/);
  });
});
