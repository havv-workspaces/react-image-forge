import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { inpaintFixture, modelFiles } from "./onnx-fixture";
import { gotoApp, makeImage, MIME, pngFile, uploadFiles } from "./fixtures";

// The service worker would answer (and hide) requests: model and runtime traffic is observed and replaced here.
test.use({ serviceWorkers: "block" });

const lama = modelFiles("lama", inpaintFixture());

async function serveModel(page: Page, opts: { fail?: boolean; stall?: boolean } = {}) {
  await page.context().route(/\/models\//, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (opts.fail) return route.fulfill({ status: 503, body: "no" });
    if (path === "/models/lama/manifest.json") return route.fulfill({ contentType: "application/json", body: lama.manifest });
    if (path === lama.partPath) {
      if (opts.stall) return; // never answered: still downloading when the test cancels
      return route.fulfill({ contentType: "application/octet-stream", body: Buffer.from(lama.part) });
    }
    return route.fulfill({ status: 404, body: "no" });
  });
}

const panel = (page: Page) => page.getByRole("tabpanel");
const stage = (page: Page) => page.getByTestId("picture");
const removeButton = (page: Page) => panel(page).getByRole("button", { name: "Remove object", exact: true });

async function open(page: Page) {
  await gotoApp(page);
  await page.getByRole("tab", { name: "Remove object" }).click();
}
async function drop(page: Page, w = 320, h = 240, name = "scene.png") {
  const picture = await makeImage(page, MIME.png, w, h);
  await uploadFiles(page, pngFile(name, picture));
  await expect(stage(page)).toBeVisible();
  return picture;
}
/** The screen position of a picture pixel, read from where the canvas really is. */
async function screen(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = (await stage(page).boundingBox())!;
  const w = await stage(page).evaluate((c: HTMLCanvasElement) => c.width);
  return [box.x + (x * box.width) / w, box.y + (y * box.width) / w];
}
/** Draws a closed lasso around a rectangle of the picture. */
async function circle(page: Page, x: number, y: number, w: number, h: number) {
  await stage(page).scrollIntoViewIfNeeded();
  await page.mouse.move(...(await screen(page, x, y)));
  await page.mouse.down();
  for (const [px, py] of [[x + w, y], [x + w, y + h], [x, y + h]] as const) await page.mouse.move(...(await screen(page, px, py)), { steps: 4 });
  await page.mouse.up();
}
async function download(page: Page) {
  const [dl] = await Promise.all([page.waitForEvent("download"), panel(page).getByRole("button", { name: "Download PNG" }).click()]);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
}
/** Pixels of two PNGs that differ, as their bounding box, plus the colour at one point of the second. */
const compare = (page: Page, a: Buffer, b: Buffer, at: [number, number]) =>
  page.evaluate(
    async ([a, b, at]) => {
      const read = async (b64: string) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const bmp = await createImageBitmap(new Blob([bytes]));
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        const g = c.getContext("2d")!;
        g.drawImage(bmp, 0, 0);
        return g.getImageData(0, 0, bmp.width, bmp.height);
      };
      const [x, y] = [await read(a as string), await read(b as string)];
      const box = { x0: Infinity, y0: Infinity, x1: -1, y1: -1 };
      for (let i = 0; i < x.data.length; i++) {
        if (x.data[i] === y.data[i]) continue;
        const p = Math.floor(i / 4);
        box.x0 = Math.min(box.x0, p % x.width);
        box.x1 = Math.max(box.x1, p % x.width);
        box.y0 = Math.min(box.y0, Math.floor(p / x.width));
        box.y1 = Math.max(box.y1, Math.floor(p / x.width));
      }
      const [px, py] = at as [number, number];
      const o = (py * y.width + px) * 4;
      return { size: [y.width, y.height], box, colour: [...y.data.slice(o, o + 3)] };
    },
    [a.toString("base64"), b.toString("base64"), at] as const,
  );
async function remove(page: Page) {
  await removeButton(page).click();
  await expect(panel(page).locator('p[role="status"]')).toContainText("Removed", { timeout: 120_000 });
}

test("removing changes only the circled area and keeps the size", async ({ page }) => {
  await serveModel(page);
  await open(page);
  const before = await drop(page);
  await expect(removeButton(page)).toBeDisabled();
  await circle(page, 100, 80, 60, 50);
  await remove(page);
  const after = await download(page);
  expect(after.name).toBe("scene.removed.png");
  const r = await compare(page, before, after.bytes, [130, 105]);
  expect(r.size).toEqual([320, 240]);
  expect(r.colour).toEqual([255, 0, 0]);
  // the circled rectangle grown by 6, give or take the rounding of screen coordinates
  expect(r.box.x0).toBeGreaterThanOrEqual(92);
  expect(r.box.y0).toBeGreaterThanOrEqual(72);
  expect(r.box.x1).toBeLessThanOrEqual(168);
  expect(r.box.y1).toBeLessThanOrEqual(138);
});

test("the selection lands where it was drawn, zoomed and rotated", async ({ page }) => {
  await serveModel(page);
  await open(page);
  const jpeg = await makeImage(page, MIME.jpeg, 320, 240);
  // APP1 "Exif" with one IFD0 entry: orientation 6, so the upright picture is 240 x 320
  const tiff = Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
  const body = Buffer.concat([Buffer.from("Exif\0\0", "binary"), tiff]);
  const rotated = Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, body.length + 2]), body, jpeg.subarray(2)]);
  await uploadFiles(page, { name: "phone.jpg", mimeType: MIME.jpeg, buffer: rotated });
  await expect(stage(page)).toBeVisible();
  expect(await stage(page).evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([240, 320]);
  await panel(page).getByRole("button", { name: "Zoom in" }).click();
  await circle(page, 90, 130, 60, 60);
  await remove(page);
  const after = await download(page);
  const r = await compare(page, rotated, after.bytes, [120, 160]);
  expect(r.colour).toEqual([255, 0, 0]);
  expect(r.box.x0).toBeGreaterThanOrEqual(82);
  expect(r.box.x1).toBeLessThanOrEqual(158);
});

test("undo and redo return the exact picture", async ({ page }) => {
  await serveModel(page);
  await open(page);
  await drop(page);
  const original = (await download(page)).bytes;
  await circle(page, 40, 40, 40, 40);
  await remove(page);
  const removed = (await download(page)).bytes;
  await panel(page).getByRole("button", { name: "Undo" }).click();
  expect((await download(page)).bytes.equals(original)).toBe(true);
  await page.keyboard.press("Control+Shift+Z");
  expect((await download(page)).bytes.equals(removed)).toBe(true);
});

for (const [name, how, text] of [["cancel", { stall: true }, ""], ["a failed model", { fail: true }, "model could not be downloaded"]] as const) {
  test(`${name} keeps the picture and the selection`, async ({ page }) => {
    await serveModel(page, how);
    await open(page);
    await drop(page);
    const original = (await download(page)).bytes;
    await circle(page, 100, 80, 60, 50);
    await removeButton(page).click();
    if (text) await expect(panel(page).getByRole("alert")).toContainText(text, { timeout: 60_000 });
    else await panel(page).getByRole("button", { name: "Cancel" }).click();
    await expect(removeButton(page)).toBeEnabled();
    expect((await download(page)).bytes.equals(original)).toBe(true);
  });
}

test("the session survives a tab change; opening another picture asks first", async ({ page }) => {
  await serveModel(page);
  await open(page);
  await drop(page);
  await circle(page, 100, 80, 60, 50);
  await remove(page);
  await page.getByRole("tab", { name: "Convert" }).click();
  await page.getByRole("tab", { name: "Remove object" }).click();
  await expect(stage(page)).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Undo" })).toBeEnabled();
  await uploadFiles(page, pngFile("other.png", await makeImage(page, MIME.png, 100, 100)));
  const ask = page.getByRole("dialog", { name: "Open another picture?" });
  await ask.getByRole("button", { name: "Keep working" }).click();
  expect(await stage(page).evaluate((c: HTMLCanvasElement) => c.width)).toBe(320);
  await uploadFiles(page, pngFile("other.png", await makeImage(page, MIME.png, 100, 100)));
  await ask.getByRole("button", { name: "Open the new picture" }).click();
  await expect.poll(() => stage(page).evaluate((c: HTMLCanvasElement) => c.width)).toBe(100);
});

test("no request carries picture data", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.method() !== "HEAD" && new URL(r.url()).pathname !== "/api/events") sent.push(`${r.method()} ${r.url()}`);
  });
  await serveModel(page);
  await open(page);
  await drop(page);
  await circle(page, 100, 80, 60, 50);
  await remove(page);
  expect(sent).toEqual([]);
});

test("touch drawing works on a phone screen", async ({ page }, info) => {
  test.skip(info.project.name !== "edge-mobile", "needs a touch screen");
  await serveModel(page);
  await open(page);
  await drop(page);
  await stage(page).scrollIntoViewIfNeeded();
  const cdp = await page.context().newCDPSession(page);
  const touch = async (type: "touchStart" | "touchMove" | "touchEnd", at?: [number, number]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  await touch("touchStart", await screen(page, 100, 80));
  for (const p of [[160, 80], [160, 130], [100, 130]] as const) await touch("touchMove", await screen(page, p[0], p[1]));
  await touch("touchEnd");
  await expect(removeButton(page)).toBeEnabled();
  await remove(page);
});

test("a saved model works offline", async ({ page, context }) => {
  await serveModel(page);
  await open(page);
  await drop(page);
  await circle(page, 100, 80, 60, 50);
  await remove(page);
  await context.setOffline(true);
  await circle(page, 200, 80, 40, 40);
  await remove(page);
});

test("nothing sticks out of the window", async ({ page }) => {
  await open(page);
  await drop(page, 2400, 1600);
  const wide = await panel(page).evaluate(() => [...document.querySelectorAll<HTMLElement>(".obj, .obj button, .obj input")].filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => el.getAttribute("aria-label") ?? el.textContent?.slice(0, 30) ?? el.className));
  expect(wide).toEqual([]);
});

test("a tap selects nothing and keeps redo", async ({ page }) => {
  await serveModel(page);
  await open(page);
  await drop(page);
  await circle(page, 100, 80, 60, 50);
  await panel(page).getByRole("button", { name: "Undo" }).click();
  await stage(page).scrollIntoViewIfNeeded();
  await page.mouse.click(...(await screen(page, 50, 50)));
  await expect(removeButton(page)).toBeDisabled();
  await expect(panel(page).getByRole("button", { name: "Redo" })).toBeEnabled();
});

test("opening another picture while removing asks first", async ({ page }) => {
  await serveModel(page, { stall: true });
  await open(page);
  await drop(page);
  await circle(page, 100, 80, 60, 50);
  await removeButton(page).click();
  await uploadFiles(page, pngFile("other.png", await makeImage(page, MIME.png, 100, 100)));
  await expect(page.getByRole("dialog", { name: "Open another picture?" })).toBeVisible();
  expect(await stage(page).evaluate((c: HTMLCanvasElement) => c.width)).toBe(320);
});

test("the picture chosen last wins", async ({ page }) => {
  await open(page);
  const big = await makeImage(page, MIME.png, 4000, 3900);
  const small = await makeImage(page, MIME.png, 64, 48);
  await uploadFiles(page, pngFile("big.png", big));
  await uploadFiles(page, pngFile("small.png", small));
  await expect(stage(page)).toBeVisible();
  await page.waitForTimeout(3000);
  expect(await stage(page).evaluate((c: HTMLCanvasElement) => c.width)).toBe(64);
});

test("Space pans right after a toolbar button was used", async ({ page }, info) => {
  test.skip(info.project.name !== "edge", "needs a keyboard");
  await open(page);
  await drop(page);
  await panel(page).getByRole("button", { name: "Brush", exact: true }).click();
  await stage(page).scrollIntoViewIfNeeded();
  const from = await screen(page, 100, 100);
  await page.mouse.move(...from);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(from[0] + 40, from[1], { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await expect(removeButton(page)).toBeDisabled(); // nothing was painted
  expect((await screen(page, 100, 100))[0]).toBeCloseTo(from[0] + 40, 0);
});

test("a picture still being read does not replace a removal started meanwhile", async ({ page }) => {
  // reading "big.png" is held until the removal is under way, however fast the browser decodes
  await page.addInitScript(() => {
    const w = window as unknown as { release?: () => void };
    const real = window.createImageBitmap.bind(window) as (...a: unknown[]) => Promise<ImageBitmap>;
    window.createImageBitmap = (async (...a: unknown[]) => {
      if (a[0] instanceof File && a[0].name === "big.png") await new Promise<void>((r) => (w.release = r));
      return real(...a);
    }) as typeof window.createImageBitmap;
  });
  await serveModel(page, { stall: true });
  await open(page);
  await drop(page);
  await circle(page, 100, 80, 60, 50);
  await uploadFiles(page, pngFile("big.png", await makeImage(page, MIME.png, 400, 300)));
  await removeButton(page).click();
  await page.evaluate(() => (window as unknown as { release?: () => void }).release!());
  await expect(page.getByRole("dialog", { name: "Open another picture?" })).toBeVisible();
  expect(await stage(page).evaluate((c: HTMLCanvasElement) => c.width)).toBe(320);
});

test("the soft-fill warning goes away once the removal starts", async ({ page }) => {
  await serveModel(page, { stall: true });
  await open(page);
  await drop(page, 1600, 1200);
  await circle(page, 100, 100, 900, 800);
  await removeButton(page).click();
  const warning = panel(page).getByText("the fill may look soft");
  await expect(warning).toBeVisible();
  await panel(page).getByRole("button", { name: "Remove anyway" }).click();
  await expect(panel(page).getByRole("button", { name: "Cancel" })).toBeVisible();
  await expect(warning).toBeHidden();
});

test("Ctrl+Z does nothing while asked about another picture", async ({ page }, info) => {
  test.skip(info.project.name !== "edge", "needs a keyboard");
  await serveModel(page);
  await open(page);
  await drop(page);
  await circle(page, 100, 80, 60, 50);
  await remove(page);
  await uploadFiles(page, pngFile("other.png", await makeImage(page, MIME.png, 100, 100)));
  const ask = page.getByRole("dialog", { name: "Open another picture?" });
  await expect(ask).toBeVisible();
  await page.keyboard.press("Control+z");
  await ask.getByRole("button", { name: "Keep working" }).click();
  await expect(panel(page).getByRole("button", { name: "Redo" })).toBeDisabled();
});

test("a format the browser cannot read still opens", async ({ page }) => {
  await open(page);
  // a 4x3 red QOI picture
  const head = Buffer.from([0x71, 0x6f, 0x69, 0x66, 0, 0, 0, 4, 0, 0, 0, 3, 3, 0]);
  const pixels = Buffer.from(Array.from({ length: 12 }, () => [0xfe, 255, 0, 0]).flat());
  await uploadFiles(page, { name: "red.qoi", mimeType: "image/qoi", buffer: Buffer.concat([head, pixels, Buffer.from([0, 0, 0, 0, 0, 0, 0, 1])]) });
  await expect(stage(page)).toBeVisible();
  expect(await stage(page).evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([4, 3]);
});
