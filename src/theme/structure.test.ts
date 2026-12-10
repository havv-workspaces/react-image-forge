import { describe, expect, it } from "vitest";
import fs from "node:fs";

const css = fs.readFileSync("src/styles.css", "utf8");
const palettes = fs.readFileSync("src/theme/palettes.css", "utf8");

describe("structure tokens in the app stylesheet", () => {
  it("never hard-codes a corner radius (only 0, 50%, inherit or a token)", () => {
    const bad = [...css.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1]!.trim()).filter((v) => !/^(0|50%|inherit|var\(--radius-[a-z]+\))$/.test(v));
    expect(bad).toEqual([]);
  });
  it("cards take their border width from the token and the row padding from --pad-card", () => {
    expect(css).toMatch(/\.row\s*\{[^}]*padding:\s*var\(--pad-card\)/);
    expect(css).not.toMatch(/border:\s*1px solid var\(--border/);
  });
  it("the app-only shape tokens it reads are defined once on :root in palettes.css", () => {
    for (const n of ["radius-medium", "font-head", "pad-card"]) {
      expect(css, `--${n} is read`).toContain(`var(--${n})`);
      expect(palettes.match(new RegExp(`--${n}:`, "g"))?.length, `--${n}`).toBe(1);
    }
  });
});
