import { expect, test, type Page } from "@playwright/test";
import { gotoApp, makeImage, MIME, pngFile, uploadFiles, waitSettled } from "./fixtures";

const THEMES = ["notebook", "workshop", "starry", "terminal"] as const;
const WIDTHS = [320, 375, 1440] as const;

async function open(page: Page, theme: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
  await gotoApp(page);
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`${theme} at ${width}px: the frames keep the layout (no sideways scroll, everything reachable)`, async ({ page }) => {
      await open(page, theme, width);
      expect(await noSideways(page)).toBe(true);
      await uploadFiles(page, pngFile("a.png", await makeImage(page, MIME.png, 40, 30)));
      await waitSettled(page, 1);
      expect(await noSideways(page)).toBe(true);
      // every card stays inside the viewport
      const outside = await page.evaluate(() => [...document.querySelectorAll(".card, .options, .drop__btn, .privacy")].filter((e) => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1; }).length);
      expect(outside).toBe(0);
      // decoration never takes a click: the real controls can be clicked (Playwright refuses if something covers them)
      await page.getByRole("button", { name: /^Download a/ }).click({ trial: true });
      await page.locator(".drop__btn").click({ trial: true });
      await page.getByRole("button", { name: "Clear all" }).click({ trial: true });
      // and the pseudo-elements are inert
      const live = await page.evaluate(() => [...document.querySelectorAll(".card, .options, .drop__btn, .privacy, .empty")].flatMap((e) => ["::before", "::after"].map((p) => getComputedStyle(e, p))).filter((c) => c.content !== "none" && c.content !== "normal" && c.pointerEvents !== "none").length);
      expect(live).toBe(0);
    });
  }
}

for (const width of [375, 1440] as const) {
  test(`a finished row's text never runs under its buttons at ${width}px`, async ({ page }) => {
    await open(page, "starry", width);
    await uploadFiles(page, pngFile("sunset.png", await makeImage(page, MIME.png, 200, 120)));
    await waitSettled(page, 1);
    const r = await page.evaluate(() => { const s = document.querySelector(".row__state")!; return { scroll: s.scrollWidth, client: s.clientWidth }; });
    expect(r.scroll).toBeLessThanOrEqual(r.client);
  });
}

test("the scenes change the shape of the cards, not their order or text", async ({ page }) => {
  const texts: string[] = [];
  const radii = new Set<string>();
  for (const theme of THEMES) {
    await open(page, theme, 1440);
    texts.push(await page.locator("main").innerText());
    radii.add(await page.evaluate(() => getComputedStyle(document.querySelector(".options")!).borderTopLeftRadius));
  }
  expect(new Set(texts).size).toBe(1);
  expect(radii.size).toBeGreaterThanOrEqual(3);
});
