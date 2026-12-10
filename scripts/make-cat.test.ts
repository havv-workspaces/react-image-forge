import { describe, expect, it } from "vitest";
import fs from "node:fs";

// The cat is cut out of mun-logo.webp by `node scripts/make-cat.mjs` (flood fill from the border) and committed.
describe("the cut-out cat images", () => {
  const files: [string, number][] = [["public/brand/mun-cat-128.webp", 12_000], ["public/brand/mun-cat-384.webp", 60_000]];
  for (const [f, max] of files) {
    it(`${f} exists, is a WebP and weighs at most ${max} bytes`, () => {
      const b = fs.readFileSync(f);
      expect(b.subarray(0, 4).toString("latin1")).toBe("RIFF");
      expect(b.subarray(8, 12).toString("latin1")).toBe("WEBP");
      expect(b.length).toBeLessThanOrEqual(max);
    });
  }
});
