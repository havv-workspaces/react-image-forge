import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { Cat } from "./Cat";
import { THEMES } from "../theme/themes";

describe("Cat", () => {
  it("is a decorative image: empty alt, hidden from screen readers, with its size as width and height", () => {
    const small = renderToStaticMarkup(createElement(Cat, { size: "small" }));
    expect(small).toContain('alt=""');
    expect(small).toContain('aria-hidden="true"');
    expect(small).toContain("/brand/mun-cat-128.webp");
    expect(small).toMatch(/width="40"/);
    const large = renderToStaticMarkup(createElement(Cat, { size: "large" }));
    expect(large).toContain("/brand/mun-cat-384.webp");
    expect(large).toMatch(/width="192"/);
    expect(large).toMatch(/class="[^"]*cat--large/);
  });
  it("takes an extra class for the place it is used in", () => {
    expect(renderToStaticMarkup(createElement(Cat, { size: "small", className: "brand__logo" }))).toMatch(/class="cat cat--small brand__logo"/);
  });
});

describe("cat.css and the filters in index.html", () => {
  const css = fs.readFileSync("src/theme/cat.css", "utf8");
  const html = fs.readFileSync("index.html", "utf8");
  for (const t of THEMES) {
    it(`${t} dresses the cat with its own filter, and that filter exists`, () => {
      const m = new RegExp(`\\[data-theme="${t}"\\][^{]*\\.cat\\s*\\{[^}]*filter:[^;]*url\\(#cat-${t}\\)`).exec(css);
      expect(m, `${t} rule`).not.toBeNull();
      expect(html).toContain(`id="cat-${t}"`);
    });
  }
  it("the cat is readable before a theme is set, and in forced-colours mode it is left as it is", () => {
    expect(css).toMatch(/\n\.cat\s*\{[^}]*filter:\s*url\(#cat-notebook\)/);
    expect(css).toMatch(/@media \(forced-colors: active\)\s*\{\s*:root\[data-theme\] \.cat\s*\{[^}]*filter:\s*none/);
  });
  it("the filters are plain colour matrices (cheap to paint, never animated)", () => {
    expect(html).not.toMatch(/feTurbulence|feGaussianBlur|feDisplacementMap/);
    expect(css).not.toMatch(/animation|transition/);
  });
  it("the page's CSP forbids inline style attributes, so index.html has none", () => {
    expect(html).not.toMatch(/\sstyle="/);
  });
  it("the inline svg that holds them takes no space and is hidden from screen readers", () => {
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"[^>]*width="0"[^>]*height="0"|<svg[^>]*width="0"[^>]*height="0"[^>]*aria-hidden="true"/);
  });
});
