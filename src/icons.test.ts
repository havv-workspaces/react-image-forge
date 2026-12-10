import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "index.html"), "utf8");

/** <link rel="...icon..."> tags of index.html: href and the optional sizes attribute. */
function iconLinks(): Array<{ rel: string; href: string; sizes?: string }> {
  return [...html.matchAll(/<link\s+([^>]*rel="[^"]*icon[^"]*"[^>]*)>/g)].map((m) => {
    const attr = (name: string) => new RegExp(`${name}="([^"]*)"`).exec(m[1]!)?.[1];
    return { rel: attr("rel")!, href: attr("href")!, sizes: attr("sizes") };
  });
}

const pngSize = (file: string) => {
  const b = readFileSync(file);
  expect(b.subarray(1, 4).toString("ascii")).toBe("PNG");
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

describe("page icons", () => {
  const links = iconLinks();

  it("declares a 64 px and a 192 px icon and an apple-touch-icon", () => {
    expect(links.map((l) => `${l.rel}:${l.sizes ?? ""}`).sort()).toEqual(["apple-touch-icon:", "icon:192x192", "icon:64x64"]);
  });

  it("every icon file exists, is square, matches its declared size and stays small", () => {
    for (const l of links) {
      const file = join(root, "public", l.href);
      expect(existsSync(file), l.href).toBe(true);
      const [w, h] = pngSize(file);
      expect(w, l.href).toBe(h);
      if (l.sizes) expect(`${w}x${h}`, l.href).toBe(l.sizes);
      expect(statSync(file).size, l.href).toBeLessThanOrEqual(60 * 1024);
    }
  });

  it("no longer ships the 543 KB non-square favicon to every visitor", () => {
    expect(html).not.toContain("mun-favicon.png");
  });
});
