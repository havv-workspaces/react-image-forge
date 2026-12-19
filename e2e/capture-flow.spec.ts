import { unzipSync } from "fflate";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { boxGlb, photo } from "./capture-helpers";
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

type Mode = "ok" | "fail" | "hang";

function fakeWorkerSource(mode: Mode, glb: Buffer): string {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  return `
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const GLB = b64(${JSON.stringify(glb.toString("base64"))});
const PNG = b64(${JSON.stringify(png)});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
self.onmessage = async (e) => {
  const { id } = e.data;
  const say = (m) => self.postMessage({ id, ...m });
  say({ type: "progress", stage: "waiting", fraction: 0 });
  if (${JSON.stringify(mode)} === "hang") return;
  await sleep(150);
  say({ type: "progress", stage: "download", fraction: 0.5, cached: false });
  await sleep(250);
  for (const stage of ["decode", "cutout", "triplane", "grid", "mesh"]) {
    say({ type: "progress", stage, fraction: 0 });
    await sleep(250);
    say({ type: "progress", stage, fraction: 1 });
  }
  if (${JSON.stringify(mode)} === "fail") return say({ type: "error", code: "model_unavailable" });
  say({ type: "done", glb: GLB, preview: new Blob([PNG], { type: "image/png" }), stats: { vertices: 8, faces: 12, parts: 1, gridSize: 192, size: [0.6, 0.8, 0.4], subject: { x0: 0, y0: 0, x1: 1, y1: 1 }, timingsMs: { decode: 1, cutout: 1, triplane: 1, grid: 1, mesh: 1 } } });
};
`;
}

/** A page that has "WebGPU" (a stub, enough for the device check) and runs `mode` instead of the real worker. */
async function fakeCapture(page: Page, mode: Mode) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: { requestAdapter: async () => ({ info: { vendor: "test", architecture: "stub" }, limits: { maxBufferSize: 2 ** 32, maxStorageBufferBindingSize: 2 ** 30 } }) },
    });
  });
  const glb = boxGlb();
  await page.route("**/assets/fast3d.worker-*.js", (route) => route.fulfill({ contentType: "text/javascript", body: fakeWorkerSource(mode, glb) }));
  await gotoApp(page);
  await page.getByRole("tab", { name: "3D Capture" }).click();
  await page.locator('input[type="file"]:not([accept*=".glb"])').setInputFiles(await photo(page, "thing.jpg", "sharp"));
  await page.waitForFunction(() => !document.querySelector('.capture__photo[data-level="checking"]'));
}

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
  await page.locator('input[type="file"]:not([accept*=".glb"])').setInputFiles(await photo(page, "thing.jpg", "sharp"));
  await page.waitForFunction(() => !document.querySelector('.capture__photo[data-level="checking"]'));
  await expect(make(page)).toBeDisabled();

  await page.locator('input[type="file"][accept*=".glb"]').setInputFiles({ name: "box.glb", mimeType: "model/gltf-binary", buffer: boxGlb() });
  await expect(page.getByRole("heading", { name: "Look and export" })).toBeVisible();
  await expect(page.locator(".capture__viewer canvas")).toBeVisible();
  await expect(page.getByRole("button", { name: /Save this view/ })).toBeEnabled();
});
