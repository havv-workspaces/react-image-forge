import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { Cat } from "./Cat";
import { catSrc } from "../theme/catSrc";
import { ThemeContext } from "../theme/ThemeContext";
import { THEMES } from "../theme/themes";

const render = (theme: string) => renderToStaticMarkup(createElement(ThemeContext.Provider, { value: theme as never }, createElement(Cat)));

describe("Cat (the big cat above the steps of an empty area)", () => {
  it("is the cat drawn in the style of the current scene", () => {
    for (const t of THEMES) {
      expect(catSrc(t)).toBe(`/brand/mun-cat-${t}-384.webp`);
      expect(render(t)).toContain(`src="/brand/mun-cat-${t}-384.webp"`);
    }
  });
  it("is decorative: empty alt, hidden from screen readers, with its size as width and height", () => {
    const html = render("starry");
    expect(html).toContain('alt=""');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toMatch(/width="192"/);
    expect(html).toMatch(/height="192"/);
    expect(html).toMatch(/class="cat cat--large"/);
  });
});

describe("the header logo and the old filters", () => {
  const header = fs.readFileSync("src/components/Header.tsx", "utf8");
  const html = fs.readFileSync("index.html", "utf8");
  const css = fs.readFileSync("src/theme/cat.css", "utf8");
  it("the logo in the header is the original picture, in every scene", () => {
    expect(header).toContain('src="/brand/mun-logo.webp"');
    expect(header).not.toContain("<Cat");
  });
  it("the logo is decorative and inert: hidden from screen readers, not draggable, never taking a click", () => {
    const tag = /<img className="brand__logo"[^>]*\/>/.exec(header)![0];
    expect(tag).toContain('aria-hidden="true"');
    expect(tag).toContain("draggable={false}");
    const styles = fs.readFileSync("src/styles.css", "utf8");
    expect(styles).toMatch(/\.brand__logo\s*\{[^}]*pointer-events:\s*none/);
  });
  it("no colour filters are left: each scene has its own drawing", () => {
    expect(html).not.toMatch(/cat-filters|<filter/);
    expect(css).not.toMatch(/filter:\s*url/);
  });
  it("the page's CSP forbids inline style attributes, so index.html has none", () => {
    expect(html).not.toMatch(/\sstyle="/);
  });
});
