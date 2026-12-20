import { unzipSync } from "fflate";
import { expect, test, type Page } from "@playwright/test";
import { boxGlb } from "./capture-helpers";
import { gotoApp } from "./fixtures";

// Needs the capture build: VITE_CAPTURE=1 pnpm build && VITE_CAPTURE=1 pnpm exec playwright test capture
test.skip(process.env.VITE_CAPTURE !== "1", "3D Capture is hidden unless the build is made with VITE_CAPTURE=1");
// A 4000 px frame on software GL (a CI runner has no GPU) takes ~7 s: exports get generous limits.
test.setTimeout(240_000);

async function openModel(page: Page) {
  await gotoApp(page);
  await page.getByRole("tab", { name: "3D Capture" }).click();
  await page.locator('input[type="file"][accept*=".glb"]').setInputFiles({ name: "box.glb", mimeType: "model/gltf-binary", buffer: boxGlb() });
  await expect(page.getByRole("heading", { name: "Look and export" })).toBeVisible();
  await expect(page.locator(".capture__viewer canvas")).toBeVisible();
}

function pngSize(b: Uint8Array): { w: number; h: number } {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { w: dv.getUint32(16), h: dv.getUint32(20) };
}

test("a .glb opens in the viewer and exports 8 angles as a 2000 x 2000 ZIP", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openModel(page);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 180_000 }), page.getByRole("button", { name: /Save 8 angles/ }).click()]);
  expect(dl.suggestedFilename()).toBe("box-ecommerce-8.zip");
  const path = await dl.path();
  const files = unzipSync(new Uint8Array(await (await import("node:fs/promises")).readFile(path)));
  expect(Object.keys(files)).toEqual(Array.from({ length: 8 }, (_, i) => `ecommerce-8-0${i + 1}-az${String(i * 45).padStart(3, "0")}-el15.png`));
  for (const png of Object.values(files)) expect(pngSize(png)).toEqual({ w: 2000, h: 2000 });
  expect(errors).toEqual([]);
});

test("the single view exports a transparent 2000 x 2000 PNG", async ({ page }) => {
  await openModel(page);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 180_000 }), page.getByRole("button", { name: /Save this view/ }).click()]);
  expect(dl.suggestedFilename()).toBe("box.png");
  const bytes = new Uint8Array(await (await import("node:fs/promises")).readFile((await dl.path())!));
  expect(pngSize(bytes)).toEqual({ w: 2000, h: 2000 });
  // colour type 6 = RGBA
  expect(bytes[25]).toBe(6);
  // the picture is not blank: decode it in the page and look at the corner and the centre
  const b64 = Buffer.from(bytes).toString("base64");
  const px = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))])) /* not fetch(data:): the site's CSP forbids it */;
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    return { corner: [...g.getImageData(2, 2, 1, 1).data], centre: [...g.getImageData(1000, 1000, 1, 1).data] };
  }, b64);
  expect(px.corner[3]).toBe(0);
  expect(px.centre[3]).toBe(255);
});

test("the background and light can be changed without errors", async ({ page }) => {
  await openModel(page);
  await page.locator(".capture__studio").getByLabel("Background").selectOption("color");
  await page.locator(".capture__studio").getByLabel("Light").selectOption("studio-hard");
  await expect(page.locator(".capture__viewer")).toHaveAttribute("data-bg", "color");
});
