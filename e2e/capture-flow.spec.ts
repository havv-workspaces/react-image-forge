import { unzipSync } from "fflate";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { boxGlb, fakeCapture, photo } from "./capture-helpers";
import { gotoApp } from "./fixtures";

// The whole 3D Capture flow with NO GPU and NO models: the page believes it has WebGPU (a stub), and the Fast 3D worker
// is replaced by a scripted one that speaks the same messages. This is what CI can run; the real worker is checked by
// hand in capture-real.spec.ts. Needs the capture build: VITE_CAPTURE=1 pnpm build (or `vite build`).
test.skip(process.env.VITE_CAPTURE !== "1", "3D Capture is hidden unless the build is made with VITE_CAPTURE=1");
// The viewer needs WebGL2 and the export draws 4000 px frames: Chromium only (Firefox and WebKit CI runners have no usable GL)
test.skip(({ browserName }) => browserName !== "chromium", "WebGL export is checked in Chromium");
// the service worker would answer the worker script from its cache before the route below can replace it
test.use({ serviceWorkers: "block" });
test.setTimeout(180_000);

const make = (page: Page) => page.getByRole("button", { name: "Make 3D" });
const panel = (page: Page) => page.locator(".capture__make");

test("photo -> Make 3D -> viewer -> ZIP of 8 pictures, with progress on the way", async ({ page }) => {
  await fakeCapture(page, "ok");
  await expect(make(page)).toBeEnabled();
  await make(page).click();
  await expect(panel(page)).toHaveAttribute("data-status", "running");
  await expect(panel(page).getByRole("status")).toContainText(/Step \d of 5/);
  await expect(panel(page)).toHaveAttribute("data-status", "done");
  await expect(panel(page).getByRole("status").first()).toHaveText("3D model ready");
  await expect(page.locator(".capture__viewer canvas")).toBeVisible();

  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Save 8 angles/ }).click()]);
  expect(dl.suggestedFilename()).toBe("thing-ecommerce-8.zip");
  const files = unzipSync(new Uint8Array(await readFile((await dl.path())!)));
  expect(Object.keys(files)).toHaveLength(8);
});

test("Cancel stops a running build and the button comes back", async ({ page }) => {
  await fakeCapture(page, "hang");
  await make(page).click();
  await expect(panel(page)).toHaveAttribute("data-status", "running");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(panel(page)).toHaveAttribute("data-status", "idle");
  await expect(make(page)).toBeEnabled();
});

test("a failure shows a plain message and Make 3D can be tried again", async ({ page }) => {
  await fakeCapture(page, "fail");
  await make(page).click();
  await expect(panel(page).getByRole("alert")).toHaveText(/could not be downloaded/);
  await expect(make(page)).toBeEnabled();
});

test("without WebGPU the page explains why, Make 3D stays off, and a .glb can still be looked at", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "gpu", { configurable: true, value: undefined }));
  await gotoApp(page);
  await page.getByRole("tab", { name: "3D Capture" }).click();
  await expect(page.getByText("This device is not supported yet.")).toBeVisible();
  await expect(page.getByText(/no WebGPU/i)).toBeVisible();
  await page.locator('input[type="file"]:not([accept*=".glb"]):not([accept=".ply"]):not([accept^="video"])').setInputFiles(await photo(page, "thing.jpg", "sharp"));
  await page.waitForFunction(() => !document.querySelector('.capture__photo[data-level="checking"]'));
  await expect(make(page)).toBeDisabled();

  await page.locator('input[type="file"][accept*=".glb"]').setInputFiles({ name: "box.glb", mimeType: "model/gltf-binary", buffer: boxGlb() });
  await expect(page.getByRole("heading", { name: "Look and export" })).toBeVisible();
  await expect(page.locator(".capture__viewer canvas")).toBeVisible();
  await expect(page.getByRole("button", { name: /Save this view/ })).toBeEnabled();
});
