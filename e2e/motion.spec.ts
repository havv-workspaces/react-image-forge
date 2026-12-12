import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./fixtures";

const THEMES = ["notebook", "workshop", "starry", "terminal"] as const;

// Counts the frames the motion canvas draws: every scene clears its canvas once per frame.
const COUNT = () => {
  const w = window as unknown as { __frames: number };
  w.__frames = 0;
  const orig = CanvasRenderingContext2D.prototype.clearRect;
  CanvasRenderingContext2D.prototype.clearRect = function (this: CanvasRenderingContext2D, ...a: [number, number, number, number]) {
    if (this.canvas.classList.contains("motion")) w.__frames++;
    return orig.apply(this, a);
  };
};
const frames = (page: Page) => page.evaluate(() => (window as unknown as { __frames: number }).__frames);
/** Frames drawn so far and the page clock, so a rate is measured over the real elapsed time (a loaded machine stretches a "2 s" wait). */
const stamp = (page: Page) => page.evaluate(() => ({ n: (window as unknown as { __frames: number }).__frames, t: performance.now() }));
const snapshot = (page: Page) => page.evaluate(() => (document.querySelector("canvas.motion") as HTMLCanvasElement).toDataURL());
const blank = (page: Page) => page.evaluate(() => { const c = document.querySelector("canvas.motion") as HTMLCanvasElement; const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return false; return true; });

async function open(page: Page, theme: string) {
  await page.addInitScript(COUNT);
  await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
  await gotoApp(page);
  await expect(page.locator("canvas.motion")).toHaveCount(1);
}

for (const theme of THEMES) {
  test(`${theme}: the scene moves, at most 30 frames a second`, async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "Playwright's WebKit has no GPU: a page that updates a canvas runs at about 6 frames a second there (13 for a bare canvas), so the loop stops by itself; that is tested below in every browser");
    await open(page, theme);
    await expect.poll(() => frames(page), { timeout: 10_000 }).toBeGreaterThan(5); // the scene chunk loaded and runs
    const a = await snapshot(page);
    const s0 = await stamp(page);
    await page.waitForTimeout(2000);
    const s1 = await stamp(page);
    const seconds = (s1.t - s0.t) / 1000;
    expect(s1.n - s0.n).toBeLessThanOrEqual(Math.ceil(seconds * 31));
    expect(s1.n - s0.n).toBeGreaterThan(seconds * 10);
    expect(await snapshot(page)).not.toBe(a);
    expect(await blank(page)).toBe(false);
  });
}

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("nothing is drawn", async ({ page }) => {
    await open(page, "terminal");
    await page.waitForTimeout(1500);
    expect(await frames(page)).toBeLessThanOrEqual(1); // the single clear made when the page sets the scene up
    expect(await blank(page)).toBe(true);
  });
});

test("it stops while the tab is hidden and runs again, once, when it is visible", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "no GPU in Playwright's WebKit: about 6 frames a second, so the loop has stopped by itself before the tab is hidden (see the slow-device test)");
  await open(page, "workshop");
  await expect.poll(() => frames(page)).toBeGreaterThan(5);
  const hide = (hidden: boolean) => page.evaluate((h) => { Object.defineProperty(document, "hidden", { configurable: true, get: () => h }); document.dispatchEvent(new Event("visibilitychange")); }, hidden);
  await hide(true);
  const stopped = await frames(page);
  await page.waitForTimeout(800);
  expect(await frames(page)).toBe(stopped);
  await hide(false);
  const f0 = await frames(page);
  await page.waitForTimeout(1000);
  expect(await frames(page) - f0).toBeLessThanOrEqual(31);
  expect(await frames(page) - f0).toBeGreaterThan(8);
});

test("switching theme many times never starts a second loop (still at most 30 frames a second)", async ({ page }) => {
  await open(page, "notebook");
  for (const i of [1, 2, 3, 0, 2, 1, 3, 0]) await page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio").nth(i).click();
  await page.waitForTimeout(1200);
  const s0 = await stamp(page);
  await page.waitForTimeout(2000);
  const s1 = await stamp(page);
  expect(s1.n - s0.n).toBeLessThanOrEqual(Math.ceil(((s1.t - s0.t) / 1000) * 31));
});

test("on a device that cannot keep up the loop stops by itself and leaves the canvas empty", async ({ page }) => {
  // every frame is delivered 220 ms late: about 4 a second, under the 8 the loop asks for
  await page.addInitScript(() => {
    const r = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => setTimeout(() => r(cb), 220) as unknown as number;
  });
  await open(page, "workshop");
  await expect.poll(async () => { const a = await frames(page); await page.waitForTimeout(1500); return (await frames(page)) - a; }, { timeout: 40_000, intervals: [200] }).toBe(0);
  expect(await blank(page)).toBe(true);
});

test("the canvas never takes a click or a tab stop and is hidden from screen readers", async ({ page }) => {
  await open(page, "starry");
  const r = await page.evaluate(() => { const c = document.querySelector("canvas.motion") as HTMLCanvasElement; const s = getComputedStyle(c); return { events: s.pointerEvents, pos: s.position, z: s.zIndex, hidden: c.getAttribute("aria-hidden"), tab: c.tabIndex }; });
  expect(r).toEqual({ events: "none", pos: "fixed", z: "-1", hidden: "true", tab: -1 });
});
