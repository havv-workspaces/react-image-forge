import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./fixtures";

const THEMES = ["notebook", "workshop", "starry", "terminal"] as const;

async function open(page: Page, theme: string) {
  await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
  await gotoApp(page);
}

test("each scene's cat has a transparent background and a visible cat", async ({ page }) => {
  await gotoApp(page);
  for (const t of THEMES) {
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
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]! > 200) n++;
      return { w: c.width, h: c.height, corners: [a(0, 0), a(c.width - 1, 0), a(0, c.height - 1), a(c.width - 1, c.height - 1)], opaque: n / (c.width * c.height) };
    }, `/brand/mun-cat-${t}-384.webp`);
    expect([r.w, r.h], t).toEqual([384, 384]);
    expect(r.corners, t).toEqual([0, 0, 0, 0]);
    expect(r.opaque, t).toBeGreaterThan(0.25);
  }
});

for (const theme of THEMES) {
  test(`${theme}: the header keeps the original logo; every empty area shows the cat drawn for the scene`, async ({ page }) => {
    await open(page, theme);
    await expect(page.locator(".brand img.brand__logo")).toHaveAttribute("src", "/brand/mun-logo.webp");
    for (const mode of ["Convert", "Edit", "Remove background", "Upscale"]) {
      await page.getByRole("tab", { name: mode }).click();
      const big = page.locator("#mode-panel img.cat--large");
      await expect(big, mode).toHaveCount(1);
      await expect(big).toHaveAttribute("src", `/brand/mun-cat-${theme}-384.webp`);
      await expect(big).toBeVisible();
      expect(await big.evaluate((e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth)).toBe(384);
    }
  });
}

test("switching scene changes the big cat with it", async ({ page }) => {
  await open(page, "notebook");
  await page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio").nth(1).click();
  await expect(page.locator("#mode-panel img.cat--large")).toHaveAttribute("src", "/brand/mun-cat-workshop-384.webp");
});

test("the cat never takes a click and the page has no new tab stop for it", async ({ page }) => {
  await open(page, "terminal");
  const r = await page.evaluate(() => [...document.querySelectorAll("img.cat")].map((e) => [e.getAttribute("alt"), e.getAttribute("aria-hidden"), (e as HTMLElement).tabIndex]));
  expect(r.length).toBeGreaterThan(0);
  for (const row of r) expect(row).toEqual(["", "true", -1]);
});
