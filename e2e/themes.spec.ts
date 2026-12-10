import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./fixtures";

const radios = (page: Page) => page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio");
const html = (page: Page) => page.locator("html");

test("the theme switch has three choices and each one sets the page theme, kept after a reload", async ({ page }) => {
  await gotoApp(page);
  await expect(radios(page)).toHaveCount(3);
  const names = await radios(page).evaluateAll((els) => els.map((e) => e.getAttribute("title")));
  expect(names).toEqual(["Light", "Dark", "Neutral"]);
  for (const [i, theme] of ["light", "dark", "neutral"].entries()) {
    await radios(page).nth(i).click();
    await expect(html(page)).toHaveAttribute("data-theme", theme);
    await expect(radios(page).nth(i)).toHaveAttribute("aria-checked", "true");
    await page.reload();
    await expect(html(page)).toHaveAttribute("data-theme", theme);
  }
});

test("the three themes paint three different page backgrounds", async ({ page }) => {
  await gotoApp(page);
  const seen = new Set<string>();
  for (const i of [0, 1, 2]) {
    await radios(page).nth(i).click();
    seen.add(await page.evaluate(() => getComputedStyle(document.body).backgroundColor || getComputedStyle(document.documentElement).backgroundColor));
  }
  expect(seen.size).toBe(3);
});

test.describe("first visit follows the system", () => {
  test.use({ colorScheme: "dark" });
  test("dark system, nothing stored: Starry Night", async ({ page }) => {
    await gotoApp(page);
    await expect(html(page)).toHaveAttribute("data-theme", "dark");
  });
});

test("a stored value that is not a theme falls back to the system scheme", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("theme", "banana"));
  await gotoApp(page);
  await expect(html(page)).toHaveAttribute("data-theme", /^(light|dark)$/);
  await expect(radios(page).filter({ has: page.locator("[aria-checked=true]") })).toHaveCount(0);
  const checked = await radios(page).evaluateAll((els) => els.filter((e) => e.getAttribute("aria-checked") === "true").length);
  expect(checked).toBe(1);
});

test("arrow keys move between themes and select them", async ({ page }) => {
  await gotoApp(page);
  await radios(page).nth(0).click();
  await radios(page).nth(0).press("ArrowRight");
  await expect(html(page)).toHaveAttribute("data-theme", "dark");
  await radios(page).nth(1).press("End");
  await expect(html(page)).toHaveAttribute("data-theme", "neutral");
  await radios(page).nth(2).press("ArrowRight"); // wraps to the first
  await expect(html(page)).toHaveAttribute("data-theme", "light");
});
