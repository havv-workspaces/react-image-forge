import { expect, test, type Page } from "@playwright/test";
import { writeSplatPly, type Splats } from "../src/capture/splat/ply";
import { gotoApp } from "./fixtures";

// Needs the capture build: VITE_CAPTURE=1 pnpm build && VITE_CAPTURE=1 pnpm exec playwright test capture
test.skip(process.env.VITE_CAPTURE !== "1", "3D Capture is hidden unless the build is made with VITE_CAPTURE=1");
// A 4000 px frame on software GL (a CI runner has no GPU) takes ~7 s: exports get generous limits.
test.setTimeout(240_000);

const RGB = [0.8, 0.2, 0.2]; // the colour every splat is baked with
/** A solid sphere of 9000 red splats, y down like a real capture, plus 12 stray splats far away and 300 nearly invisible ones. */
function sphere(): Uint8Array {
  const n = 9000 + 12 + 300;
  const s: Splats = { count: n, position: new Float32Array(n * 3), scale: new Float32Array(n * 3).fill(Math.log(0.05)), rotation: new Float32Array(n * 4), opacity: new Float32Array(n).fill(4), dc: new Float32Array(n * 3), restCount: 0, rest: new Float32Array(0) };
  let seed = 11;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < n; i++) {
    s.rotation.set([1, 0, 0, 0], i * 4);
    s.dc.set(RGB.map((c) => (c - 0.5) / 0.2820948), i * 3);
    if (i < 9000) {
      let x, y, z;
      do { x = rnd() * 2 - 1; y = rnd() * 2 - 1; z = rnd() * 2 - 1; } while (x * x + y * y + z * z > 1);
      s.position.set([x, y, z], i * 3);
    } else if (i < 9012) s.position.set([40 + i, -40, 40], i * 3);
    else {
      s.position.set([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], i * 3);
      s.opacity[i] = -6;
    }
  }
  return writeSplatPly(s);
}

async function openSplat(page: Page) {
  await gotoApp(page);
  await page.getByRole("tab", { name: "3D Capture" }).click();
  await page.locator('input[type="file"][accept=".ply"]').setInputFiles({ name: "ball.ply", mimeType: "application/octet-stream", buffer: Buffer.from(sphere()) });
  await expect(page.getByRole("heading", { name: "Look and export" })).toBeVisible();
  await expect(page.locator(".capture__viewer canvas")).toBeVisible();
  await expect(page.getByRole("button", { name: /Save this view/ })).toBeEnabled({ timeout: 30_000 });
}

test("a splat opens in the shared viewer, the light controls are hidden, and a view exports as a transparent PNG with no halo", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openSplat(page);
  await expect(page.locator(".capture__studio").getByLabel("Light")).toHaveCount(0);
  await page.locator(".capture__studio").getByLabel("Background").selectOption("transparent");
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 180_000 }), page.getByRole("button", { name: /Save this view/ }).click()]);
  expect(dl.suggestedFilename()).toBe("ball.png");
  const bytes = new Uint8Array(await (await import("node:fs/promises")).readFile((await dl.path())!));
  const b64 = Buffer.from(bytes).toString("base64");
  const r = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))])) /* not fetch(data:): the site's CSP forbids it */;
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    // The browser hands back premultiplied-then-unpremultiplied values: judge only the hue of pixels that are visible.
    let visible = 0, edge = 0, offHue = 0, strayFar = 0;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3]!;
      if (a < 24) continue;
      visible++;
      if (a < 230) edge++;
      const [R, G, B] = [d[i]!, d[i + 1]!, d[i + 2]!];
      // a red ball: red clearly above green and blue. A halo shows as grey/white/black fringe.
      if (!(R > G * 1.6 && R > B * 1.6)) offHue++;
    }
    for (const [x, y] of [[4, 4], [img.width - 5, 4], [4, img.height - 5], [img.width - 5, img.height - 5]]) if (d[(y! * img.width + x!) * 4 + 3]! !== 0) strayFar++;
    return { w: img.width, h: img.height, visible, edge, offHue, strayFar, centreA: d[(1000 * img.width + 1000) * 4 + 3]! };
  }, b64);
  expect(r.w).toBe(2000);
  expect(r.h).toBe(2000);
  expect(r.strayFar).toBe(0);
  expect(r.centreA).toBeGreaterThan(200);
  expect(r.visible).toBeGreaterThan(100_000);
  expect(r.edge).toBeGreaterThan(200); // there is a soft edge to judge
  expect(r.offHue / r.visible).toBeLessThan(0.003); // no grey, white or black fringe around the ball
  expect(errors).toEqual([]);
});

test("a splat exports 8 angles", async ({ page }) => {
  test.skip(!!process.env.CI, "8 splat frames at 4000 px take minutes on a runner with no GPU; the single view and the mesh ZIP cover the export path in CI");
  await openSplat(page);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 180_000 }), page.getByRole("button", { name: /Save 8 angles/ }).click()]);
  expect(dl.suggestedFilename()).toBe("ball-ecommerce-8.zip");
  const { unzipSync } = await import("fflate");
  const files = unzipSync(new Uint8Array(await (await import("node:fs/promises")).readFile((await dl.path())!)));
  expect(Object.keys(files)).toHaveLength(8);
});

test("clean up removes the haze and the strays through the job engine", async ({ page }) => {
  await gotoApp(page);
  await page.getByRole("tab", { name: "3D Capture" }).click();
  await page.locator('input[type="file"][accept=".ply"]').setInputFiles({ name: "ball.ply", mimeType: "application/octet-stream", buffer: Buffer.from(sphere()) });
  await page.getByRole("button", { name: /Clean up splat/ }).click();
  const msg = page.getByText(/Cleaned up: 9312 to \d+ splats/);
  await expect(msg).toBeVisible({ timeout: 30_000 });
  const to = Number((await msg.textContent())!.match(/to (\d+)/)![1]);
  expect(to).toBeLessThan(9312 - 300 - 12 + 1);
  expect(to).toBeGreaterThan(8500);
});
