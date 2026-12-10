import { describe, expect, it } from "vitest";
import fs from "node:fs";

const source = fs.readFileSync("public/theme-init.js", "utf8");

/** Runs the pre-paint script against a fake page. */
function run({ stored, dark, throws }: { stored?: string | null; dark: boolean; throws?: boolean }) {
  const dataset: Record<string, string> = {};
  const meta: Record<string, string> = {};
  const document = {
    documentElement: { dataset },
    querySelector: () => ({ setAttribute: (k: string, v: string) => (meta[k] = v) }),
  };
  const localStorage = { getItem: () => { if (throws) throw new Error("blocked"); return stored ?? null; } };
  const matchMedia = () => ({ matches: dark });
  new Function("document", "localStorage", "matchMedia", source)(document, localStorage, matchMedia);
  return { theme: dataset.theme, meta: meta.content };
}

describe("theme-init.js (runs before the first paint)", () => {
  it("applies each stored theme and colours the browser bar to match", () => {
    expect(run({ stored: "neutral", dark: false })).toEqual({ theme: "neutral", meta: "#0e1f2e" });
    expect(run({ stored: "light", dark: true })).toEqual({ theme: "light", meta: "#fbf5e6" });
    expect(run({ stored: "dark", dark: false })).toEqual({ theme: "dark", meta: "#0b1733" });
  });
  it("follows the system scheme when nothing valid is stored", () => {
    for (const stored of [null, "banana", "Neutral", ""]) {
      expect(run({ stored, dark: true }).theme).toBe("dark");
      expect(run({ stored, dark: false }).theme).toBe("light");
    }
  });
  it("still sets a theme when storage is blocked", () => {
    expect(run({ dark: true, throws: true }).theme).toBe("dark");
  });
});
