import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./fixtures";

// A service worker sends its own requests, which page.route does not see (WebKit on a real server showed it): these
// specs are about the page, so the worker is off and the routes below decide what loads.
test.use({ serviceWorkers: "block" });

const radios = (page: Page) => page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio");
const html = (page: Page) => page.locator("html");

test("the theme switch has four choices and each one sets the page theme, kept after a reload", async ({ page }) => {
  await gotoApp(page);
  await expect(radios(page)).toHaveCount(4);
  const names = await radios(page).evaluateAll((els) => els.map((e) => e.getAttribute("title")));
  expect(names).toEqual(["Notebook", "Workshop", "Starry night", "Terminal"]);
  for (const [i, theme] of ["notebook", "workshop", "starry", "terminal"].entries()) {
    await radios(page).nth(i).click();
    await expect(html(page)).toHaveAttribute("data-theme", theme);
    await expect(radios(page).nth(i)).toHaveAttribute("aria-checked", "true");
    await page.reload();
    await expect(html(page)).toHaveAttribute("data-theme", theme);
  }
});

test("the four themes paint four different page backgrounds", async ({ page }) => {
  await gotoApp(page);
  const seen = new Set<string>();
  for (const [i, theme] of ["notebook", "workshop", "starry", "terminal"].entries()) {
    await radios(page).nth(i).click();
    await expect(html(page)).toHaveAttribute("data-theme", theme); // the switch waits a moment for the new pictures
    // the colour token, not the computed colour: the body fades between themes, so a read right after the click is mid-fade
    seen.add(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim()));
  }
  expect(seen.size).toBe(4);
});

test.describe("first visit follows the system", () => {
  test.use({ colorScheme: "dark" });
  test("dark system, nothing stored: Starry night", async ({ page }) => {
    await gotoApp(page);
    await expect(html(page)).toHaveAttribute("data-theme", "starry");
  });
});

test("a stored value that is not a theme falls back to the system scheme", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("theme", "banana"));
  await gotoApp(page);
  await expect(html(page)).toHaveAttribute("data-theme", /^(notebook|starry)$/);
  await expect(radios(page).filter({ has: page.locator("[aria-checked=true]") })).toHaveCount(0);
  const checked = await radios(page).evaluateAll((els) => els.filter((e) => e.getAttribute("aria-checked") === "true").length);
  expect(checked).toBe(1);
});

test("arrow keys move between themes and select them", async ({ page }) => {
  await gotoApp(page);
  await radios(page).nth(0).click();
  await radios(page).nth(0).press("ArrowRight");
  await expect(html(page)).toHaveAttribute("data-theme", "workshop");
  await radios(page).nth(1).press("End");
  await expect(html(page)).toHaveAttribute("data-theme", "terminal");
  await radios(page).nth(3).press("ArrowRight"); // wraps to the first
  await expect(html(page)).toHaveAttribute("data-theme", "notebook");
});

const art = (page: Page) => page.evaluate(() => document.documentElement.style.getPropertyValue("--bg-art"));
const variant = (page: Page) => html(page).getAttribute("data-bg");

test("each theme shows one of its own painted backgrounds, from our own origin only", async ({ page }) => {
  const foreign: string[] = [];
  const origin = new URL((await gotoAppUrl(page))).origin;
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.protocol.startsWith("http") && u.origin !== origin) foreign.push(r.url());
  });
  for (const [i, theme] of ["notebook", "workshop", "starry", "terminal"].entries()) {
    await radios(page).nth(i).click();
    await expect.poll(() => art(page)).toContain(`/backgrounds/${theme}-`);
    expect(await variant(page)).toMatch(/^[1-2]$/);
  }
  expect(foreign).toEqual([]);
});

test("Change background cycles through the two pictures and the choice survives a reload", async ({ page }) => {
  await gotoApp(page);
  await radios(page).nth(2).click();
  await expect(html(page)).toHaveAttribute("data-theme", "starry");
  await expect.poll(() => variant(page)).toMatch(/^[1-2]$/);
  const start = Number(await variant(page));
  const button = page.getByRole("button", { name: "Change background" });
  const seen = [start];
  for (let i = 0; i < 2; i++) {
    await button.click();
    const want = String((seen.at(-1)! % 2) + 1);
    await expect.poll(() => variant(page)).toBe(want);
    seen.push(Number(want));
  }
  expect(new Set(seen).size).toBe(2);
  await page.reload();
  await expect.poll(() => variant(page)).toBe(String(seen.at(-1)));
});

test("if the pictures cannot be loaded the page is still readable on the plain theme colour", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.context().route(/\/backgrounds\//, (route) => route.abort());
  await gotoApp(page);
  await radios(page).nth(2).click();
  await expect(html(page)).toHaveAttribute("data-theme", "starry");
  expect(await variant(page)).toBeNull(); // no manifest, no picture
  const colour = await page.evaluate(() => getComputedStyle(document.body, "::before").backgroundColor);
  expect(colour).not.toBe("rgba(0, 0, 0, 0)");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the picture files are cached forever but the manifest is revalidated (real _headers needs wrangler: checked in the unit test)", async ({ page }) => {
  await gotoApp(page);
  const res = await page.request.get("/backgrounds/backgrounds.json");
  expect(res.ok()).toBe(true);
  const json = (await res.json()) as Record<string, unknown[]>;
  expect(Object.keys(json).sort()).toEqual(["notebook", "starry", "terminal", "workshop"]);
});

test("a theme name stored by an older version opens the matching scene and is rewritten", async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("theme", "dark"); } });
  await gotoApp(page);
  await expect(html(page)).toHaveAttribute("data-theme", "starry");
  expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe("starry");
});

async function gotoAppUrl(page: Page): Promise<string> {
  await gotoApp(page);
  return page.url();
}
