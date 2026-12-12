import { describe, expect, it } from "vitest";
import fs from "node:fs";

// `node scripts/make-cat.mjs` draws the big cat once per scene (scripts/cat-styles.mjs; the workshop cat is the owner's
// robot drawing, art/cats/mun-robot.webp, with its lights turned orange) and the result is committed.
describe("the cats of the four scenes", () => {
  for (const t of ["notebook", "workshop", "starry", "terminal"]) {
    it(`public/brand/mun-cat-${t}-384.webp exists, is a WebP and weighs at most 80 KB`, () => {
      const b = fs.readFileSync(`public/brand/mun-cat-${t}-384.webp`);
      expect(b.subarray(0, 4).toString("latin1")).toBe("RIFF");
      expect(b.subarray(8, 12).toString("latin1")).toBe("WEBP");
      expect(b.length).toBeLessThanOrEqual(80_000);
    });
  }
  it("the single recoloured cut-outs of before are gone (the header keeps the original logo)", () => {
    expect(fs.existsSync("public/brand/mun-cat-128.webp")).toBe(false);
    expect(fs.existsSync("public/brand/mun-cat-384.webp")).toBe(false);
    expect(fs.existsSync("public/brand/mun-logo.webp")).toBe(true);
  });
});
