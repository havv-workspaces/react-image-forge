import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { THEMES } from "./themes";

// The look of every card and control per scene. The layout stays: frames only set shape tokens and decoration.
const raw = fs.readFileSync("src/theme/frames.css", "utf8");
const css = raw.replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1]!.trim(), body: m[2]!, pseudo: /::(before|after)/.test(m[1]!) }));
const themeRules = rules.filter((r) => /\[data-theme=/.test(r.selector));
const decls = (body: string) => [...body.matchAll(/([a-z-]+)\s*:\s*([^;]+);/gi)].map((d) => [d[1]!.toLowerCase(), d[2]!.trim()] as const);

const SHARED = ["radius-card", "radius-control", "radius-small", "radius-tiny", "radius-pill", "border-w", "shadow-card"];
const APP = ["radius-medium", "font-head", "pad-card"];

describe("frames.css", () => {
  for (const theme of THEMES) {
    it(`${theme} defines every structure token on its own :root block`, () => {
      const block = rules.find((r) => r.selector === `:root[data-theme="${theme}"]`);
      expect(block, `${theme} block`).toBeTruthy();
      const names = decls(block!.body).map(([k]) => k);
      for (const n of [...SHARED, ...APP]) expect(names, `${theme} --${n}`).toContain(`--${n}`);
    });
  }

  it("the four scenes do not all have the same shape", () => {
    const radius = THEMES.map((t) => decls(rules.find((r) => r.selector === `:root[data-theme="${t}"]`)!.body).find(([k]) => k === "--radius-card")![1]);
    expect(new Set(radius).size).toBeGreaterThanOrEqual(3);
  });

  it("never changes the layout: no display, flex/grid, order, margin, padding, gap, float or size on real elements", () => {
    const banned = /^(display|flex.*|grid.*|order|margin.*|padding.*|gap|float|visibility|overflow.*)$/;
    for (const r of themeRules) {
      for (const [k] of decls(r.body)) expect(banned.test(k), `${r.selector} { ${k} }`).toBe(false);
      if (!r.pseudo) for (const [k] of decls(r.body)) expect(/^(width|height|min-.*|max-.*|top|right|bottom|left|inset.*)$/.test(k), `${r.selector} { ${k} }`).toBe(false);
    }
  });

  it("decoration is drawn by pseudo-elements that never take clicks and carry no text", () => {
    for (const r of rules.filter((x) => x.pseudo)) {
      const d = Object.fromEntries(decls(r.body));
      expect(d.content, r.selector).toBe('""');
      expect(d["pointer-events"], r.selector).toBe("none");
      expect(d.position, r.selector).toBe("absolute");
    }
  });

  it("decoration pseudo-elements stay inside the card's padding: a strip or corner within 18px of an edge, never over the content", () => {
    const px = (v: string | undefined) => (v === undefined ? undefined : /^-?[\d.]+px$/.test(v) ? parseFloat(v) : v === "0" ? 0 : undefined);
    for (const r of rules.filter((x) => x.pseudo)) {
      const d = Object.fromEntries(decls(r.body));
      if (d.inset === "0") {
        // the rivets: circles centred 7px from a corner and 4px wide
        const centres = [...(d.background ?? "").matchAll(/circle at (calc\([^)]*\)|[\d.]+px) (calc\([^)]*\)|[\d.]+px),/g)].map((m) => [m[1], m[2]]);
        expect(centres.length, `${r.selector} rivets`).toBe(4);
        for (const [x, y] of centres) for (const c of [x, y]) expect(["7px", "calc(100% - 7px)"], `${r.selector} ${c}`).toContain(c);
        continue;
      }
      const fits = (edge: string, size: string) => px(d[edge]) !== undefined && px(d[size]) !== undefined && px(d[edge])! + px(d[size])! <= 18;
      const along = (fits("top", "height") || fits("bottom", "height") || fits("left", "width") || fits("right", "width"));
      expect(along, `${r.selector} sits inside the padding zone`).toBe(true);
    }
  });

  it("textures under text are faint: every translucent colour in a real element's background is at most 6% opaque", () => {
    for (const r of themeRules.filter((x) => !x.pseudo)) {
      for (const [k, v] of decls(r.body)) {
        if (k !== "background-image" && k !== "background") continue;
        for (const a of v.matchAll(/rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)/g)) expect(Number(a[1]), `${r.selector} ${a[0]}`).toBeLessThanOrEqual(0.06);
      }
    }
  });

  it("the starry corner swirl is not drawn over the privacy sentence", () => {
    expect(css).not.toMatch(/data-theme="starry"\]\s+\.privacy::after/);
  });

  it("keeps the keyboard focus ring: no rule removes an outline", () => {
    expect(css).not.toMatch(/outline\s*:\s*(none|0)/);
  });

  it("uses only fonts that are already there: the app's own stacks and system serif faces", () => {
    for (const r of themeRules) {
      for (const [k, v] of decls(r.body)) {
        if (k !== "--font-head" && k !== "font-family") continue;
        for (const f of v.split(",").map((s) => s.trim().replace(/^["']|["']$/g, ""))) {
          expect(["var(--font)", "var(--mono)", "Georgia", "Times New Roman", "Iowan Old Style", "Palatino Linotype", "serif", "ui-monospace"], `${r.selector} ${f}`).toContain(f);
        }
      }
    }
  });
});
