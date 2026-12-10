import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { composite, contrastRatio, parsePalette } from "./contrast";
import { THEMES } from "./themes";

const tokens = fs.readFileSync("vendor/react-shared/src/styles/tokens.css", "utf8");
const palettes = fs.readFileSync("src/theme/palettes.css", "utf8");

describe("contrastRatio", () => {
  it("matches the WCAG definition", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    const grey = contrastRatio("#777777", "#ffffff");
    expect(grey).toBeGreaterThan(4.4);
    expect(grey).toBeLessThan(4.6);
  });
  it("composites a translucent colour over its background before measuring", () => {
    expect(composite("rgba(255, 255, 255, 0.5)", "#000000")).toBe("#808080");
    expect(contrastRatio("rgba(255, 255, 255, 0.5)", "#000000")).toBeCloseTo(contrastRatio("#808080", "#000000"), 5);
  });
  it("rejects a colour it cannot read instead of guessing", () => {
    expect(() => contrastRatio("tomato", "#fff")).toThrow(/colour/i);
  });
});

describe("palettes.css", () => {
  const REQUIRED = ["bg", "bg-soft", "card", "card-hover", "field", "border", "border-strong", "text", "muted", "accent", "accent-ink", "accent-text", "accent-soft", "ok", "warn", "danger", "danger-soft", "shadow", "focus", "ember", "glow"];

  for (const theme of THEMES) {
    describe(theme, () => {
      const p = parsePalette(tokens, palettes, theme);

      it("defines every colour token", () => {
        for (const name of REQUIRED) expect(p[name], `--${name}`).toBeTruthy();
      });

      it("reads at WCAG AA: 4.5:1 for text, 3:1 for component edges and focus", () => {
        const on = (fg: string, bg: string) => contrastRatio(composite(p[fg]!, p[bg]!), p[bg]!);
        const text: [string, string][] = [
          ["text", "bg"], ["text", "card"], ["text", "field"], ["muted", "bg"], ["muted", "card"],
          ["accent-ink", "accent"], ["accent-text", "bg"], ["accent-text", "card"],
          ["danger", "card"], ["ok", "card"], ["warn", "card"], ["danger", "bg"],
        ];
        for (const [fg, bg] of text) expect(on(fg, bg), `${theme}: --${fg} on --${bg}`).toBeGreaterThanOrEqual(4.5);
        for (const [fg, bg] of [["border-strong", "card"], ["border-strong", "bg"], ["focus", "bg"], ["focus", "card"], ["accent", "bg"]] as [string, string][]) {
          expect(on(fg, bg), `${theme}: --${fg} on --${bg}`).toBeGreaterThanOrEqual(3);
        }
      });
    });
  }

  it("each theme has a veil over its painting dense enough (at least 80% opaque) that the AA pairs above still hold", () => {
    for (const theme of THEMES) {
      const veil = parsePalette(tokens, palettes, theme).veil;
      expect(veil, `${theme} --veil`).toBeTruthy();
      const alpha = /rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)/.exec(veil!);
      expect(alpha, `${theme} --veil is rgba`).not.toBeNull();
      expect(Number(alpha![1])).toBeGreaterThanOrEqual(0.8);
    }
  });

  it("the three themes look different (their page backgrounds are not the same colour)", () => {
    const bgs = THEMES.map((t) => parsePalette(tokens, palettes, t).bg);
    expect(new Set(bgs).size).toBe(3);
  });
});
