import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./fixtures";

const THEMES = ["notebook", "workshop", "starry", "terminal"] as const;

async function open(page: Page, theme: string) {
  await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
  await gotoApp(page);
}

test("the cat images have a transparent background and a visible cat", async ({ page }) => {
  await gotoApp(page);
  for (const f of ["/brand/mun-cat-128.webp", "/brand/mun-cat-384.webp"]) {
    const r = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext("2d")!;
      g.drawImage(img, 0, 0);
      const a = (x: number, y: number) => g.getImageData(x, y, 1, 1).data[3]!;
      const opaque = (() => { const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]! > 200) n++; return n / (c.width * c.height); })();
      return { w: c.width, h: c.height, corners: [a(0, 0), a(c.width - 1, 0), a(0, c.height - 1), a(c.width - 1, c.height - 1)], opaque };
    }, f);
    expect(r.w).toBe(r.h);
    expect(r.corners).toEqual([0, 0, 0, 0]);
    expect(r.opaque).toBeGreaterThan(0.25); // the cat fills the square (cropped to its outline), not a speck
  }
});

for (const theme of THEMES) {
  test(`${theme}: the cat is in the header and over the steps of every empty area, in the scene's own filter`, async ({ page }) => {
    await open(page, theme);
    const head = page.locator(".brand img.cat");
    await expect(head).toHaveCount(1);
    expect(await head.evaluate((e) => getComputedStyle(e).filter)).toContain(`cat-${theme}`);
    for (const mode of ["Convert", "Edit", "Remove background", "Upscale"]) {
      await page.getByRole("tab", { name: mode }).click();
      const big = page.locator("#mode-panel img.cat--large");
      await expect(big, mode).toHaveCount(1);
      await expect(big).toBeVisible();
      expect(await big.evaluate((e) => getComputedStyle(e).filter)).toContain(`cat-${theme}`);
    }
  });
}

test("the cat never takes a click and the page has no new tab stop for it", async ({ page }) => {
  await open(page, "terminal");
  const r = await page.evaluate(() => [...document.querySelectorAll("img.cat")].map((e) => [e.getAttribute("alt"), e.getAttribute("aria-hidden"), (e as HTMLElement).tabIndex]));
  for (const row of r) expect(row).toEqual(["", "true", -1]);
});
