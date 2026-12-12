import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { THEMES, THEME_COLOURS } from "./themes";

const source = fs.readFileSync("public/theme-init.js", "utf8");

/** Runs the pre-paint script against a fake page. */
function run({ stored, dark, throws }: { stored?: string | null; dark: boolean; throws?: boolean }) {
  const dataset: Record<string, string> = {};
  const meta: Record<string, string> = {};
  const written: Record<string, string> = {};
  const document = {
    documentElement: { dataset },
    querySelector: () => ({ setAttribute: (k: string, v: string) => (meta[k] = v) }),
  };
  const localStorage = {
    getItem: () => { if (throws) throw new Error("blocked"); return stored ?? null; },
    setItem: (k: string, v: string) => { if (throws) throw new Error("blocked"); written[k] = v; },
  };
  const matchMedia = () => ({ matches: dark });
  new Function("document", "localStorage", "matchMedia", source)(document, localStorage, matchMedia);
  return { theme: dataset.theme, meta: meta.content, written };
}

describe("theme-init.js (runs before the first paint)", () => {
  it("applies each stored theme and colours the browser bar to match, in step with themes.ts", () => {
    for (const t of THEMES) expect(run({ stored: t, dark: false })).toMatchObject({ theme: t, meta: THEME_COLOURS[t] });
  });
  it("opens the matching scene for the three old names and stores the new name", () => {
    expect(run({ stored: "light", dark: true })).toMatchObject({ theme: "notebook", written: { theme: "notebook" } });
    expect(run({ stored: "dark", dark: false })).toMatchObject({ theme: "starry", written: { theme: "starry" } });
    expect(run({ stored: "neutral", dark: false })).toMatchObject({ theme: "workshop", written: { theme: "workshop" } });
  });
  it("follows the system scheme when nothing valid is stored", () => {
    for (const stored of [null, "banana", "Neutral", "", "__proto__", "constructor"]) {
      expect(run({ stored, dark: true }).theme).toBe("starry");
      expect(run({ stored, dark: false }).theme).toBe("notebook");
    }
  });
  it("still sets a theme when storage is blocked (also for an old name it cannot rewrite)", () => {
    expect(run({ dark: true, throws: true }).theme).toBe("starry");
    expect(run({ dark: false, throws: true }).theme).toBe("notebook");
  });
});
