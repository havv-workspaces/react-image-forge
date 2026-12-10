import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./fixtures";

const radios = (page: Page) => page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio");
const html = (page: Page) => page.locator("html");
const edges = (page: Page) => page.locator("[data-theme-edge]");

// counts the transitions the page starts (the original API still runs)
const SPY = () => {
  const w = window as unknown as { __vt: number };
  w.__vt = 0;
  const d = document as unknown as { startViewTransition?: (cb: () => void) => unknown };
  const orig = d.startViewTransition?.bind(document);
  if (orig) d.startViewTransition = (cb) => { w.__vt++; return orig(cb); };
};
const started = (page: Page) => page.evaluate(() => (window as unknown as { __vt: number }).__vt);
const hasApi = (page: Page) => page.evaluate(() => typeof (document as unknown as { startViewTransition?: unknown }).startViewTransition === "function");

test.describe("with the View Transitions API", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(SPY);
    await page.addInitScript(() => localStorage.setItem("theme", "notebook"));
    await gotoApp(page);
  });

  test("one click starts one sweep, ends on the chosen scene and leaves nothing behind", async ({ page }) => {
    test.skip(!(await hasApi(page)), "this browser has no View Transitions API: the immediate path is tested below");
    await radios(page).nth(3).click();
    await expect(html(page)).toHaveAttribute("data-theme", "terminal", { timeout: 5000 });
    expect(await started(page)).toBe(1);
    await expect(edges(page)).toHaveCount(0, { timeout: 5000 });
    await expect.poll(() => html(page).evaluate((e) => e.hasAttribute("data-theme-sweep") || e.style.getPropertyValue("--vt-ms") !== "")).toBe(false);
    await expect(radios(page).nth(3)).toHaveAttribute("aria-checked", "true");
    await expect(radios(page).nth(3)).toBeFocused(); // focus stays on the control that was used
  });

  test("the sweep is visible: partway through, the page shows both scenes", async ({ page }) => {
    test.skip(!(await hasApi(page)), "no View Transitions API");
    await radios(page).nth(3).click();
    await expect(edges(page)).toHaveCount(1, { timeout: 3000 });
    await expect(edges(page)).toHaveCount(0, { timeout: 5000 });
  });

  test("two quick clicks end on the second choice, with one edge at most and nothing left behind", async ({ page }) => {
    await radios(page).nth(1).click();
    await radios(page).nth(2).click();
    await expect(html(page)).toHaveAttribute("data-theme", "starry", { timeout: 5000 });
    await page.waitForTimeout(1500);
    await expect(html(page)).toHaveAttribute("data-theme", "starry");
    await expect(radios(page).nth(2)).toHaveAttribute("aria-checked", "true");
    await expect(edges(page)).toHaveCount(0);
  });

  test("the new scene's picture is the one in place after the switch", async ({ page }) => {
    await radios(page).nth(2).click();
    await expect(html(page)).toHaveAttribute("data-theme", "starry", { timeout: 5000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--bg-art"))).toContain("/backgrounds/starry-");
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("the scene changes at once, without a transition", async ({ page }) => {
    await page.addInitScript(SPY);
    await gotoApp(page);
    await radios(page).nth(1).click();
    await expect(html(page)).toHaveAttribute("data-theme", "workshop");
    expect(await started(page)).toBe(0);
    await expect(edges(page)).toHaveCount(0);
  });
});

test("the choice is shown at once, even while the new pictures are still loading", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("theme", "notebook"));
  await page.route(/\/backgrounds\/.*\.(avif|webp)$/, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await gotoApp(page);
  await radios(page).nth(3).click();
  await expect(radios(page).nth(3)).toHaveAttribute("aria-checked", "true", { timeout: 200 }); // at once
  await expect(html(page)).toHaveAttribute("data-theme", "notebook"); // the scene itself waits a moment for its pictures
  await expect(html(page)).toHaveAttribute("data-theme", "terminal", { timeout: 5000 });
});

test("a browser whose startViewTransition throws still changes the scene, with no error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => { (document as unknown as { startViewTransition: () => never }).startViewTransition = () => { throw new Error("not now"); }; });
  await gotoApp(page);
  await radios(page).nth(3).click();
  await expect(html(page)).toHaveAttribute("data-theme", "terminal");
  await expect(edges(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("without the API the scene still changes", async ({ page }) => {
  await page.addInitScript(() => { (document as unknown as { startViewTransition?: unknown }).startViewTransition = undefined; });
  await gotoApp(page);
  await radios(page).nth(2).click();
  await expect(html(page)).toHaveAttribute("data-theme", "starry");
  await expect(edges(page)).toHaveCount(0);
});
