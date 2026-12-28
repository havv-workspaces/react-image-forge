import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { PAINTER_INPUTS } from "../src/style/painter-inputs";
import { gotoApp, makeImage, MIME, pngFile, uploadFiles } from "./fixtures";
import { colourFixture, linesFixture, modelFiles, painterFixture, portraitFixture } from "./onnx-fixture";

// The service worker would answer (and hide) requests: model and runtime traffic is observed and replaced here.
test.use({ serviceWorkers: "block" });

const MODELS = [
  ["line-pen", modelFiles("line-pen", linesFixture())],
  ["line-sketch", modelFiles("line-sketch", linesFixture())],
  ["line-contour", modelFiles("line-contour", linesFixture())],
  ["portrait", modelFiles("portrait", portraitFixture())],
  ["painter", modelFiles("painter", painterFixture(PAINTER_INPUTS))],
  ["ddcolor-tiny", modelFiles("ddcolor-tiny", colourFixture())],
] as const;

async function serveModels(page: Page, opts: { stall?: boolean } = {}) {
  const hits: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith("/models/")) hits.push(path);
  });
  await page.context().route(/\/models\//, async (route) => {
    const path = new URL(route.request().url()).pathname;
    for (const [id, files] of MODELS) {
      if (path === `/models/${id}/manifest.json`) return route.fulfill({ contentType: "application/json", body: files.manifest });
      if (path === files.partPath) {
        if (opts.stall) return; // never answered: still downloading when the test cancels
        return route.fulfill({ contentType: "application/octet-stream", body: Buffer.from(files.part) });
      }
    }
    return route.fulfill({ status: 404, body: "no" });
  });
  return hits;
}
const downloaded = (hits: string[]) => [...new Set(hits.filter((h) => h.includes(".part")).map((h) => h.split("/")[2]))];

const panel = (page: Page) => page.getByRole("tabpanel");
const result = (page: Page) => page.getByTestId("result");
const pick = (page: Page, name: string) => panel(page).getByRole("radio", { name, exact: true }).check({ force: true });
const shows = (page: Page, style: string) => expect(result(page)).toHaveAttribute("data-state", new RegExp(`^${style}(\\||$)`), { timeout: 120_000 });
const getButton = (page: Page) => panel(page).getByRole("button", { name: /^Download and apply/ });

async function open(page: Page) {
  await gotoApp(page);
  await page.getByRole("tab", { name: "Style" }).click();
}
async function drop(page: Page, w = 320, h = 240, name = "scene.png") {
  await uploadFiles(page, pngFile(name, await makeImage(page, MIME.png, w, h)));
  await expect(result(page)).toBeAttached();
}
async function apply(page: Page, name: string, style: string) {
  await pick(page, name);
  await getButton(page).click();
  await shows(page, style);
}
async function save(page: Page) {
  const [dl] = await Promise.all([page.waitForEvent("download"), panel(page).getByRole("button", { name: "Download PNG" }).click()]);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
}
const pngSize = (b: Buffer) => [b.readUInt32BE(16), b.readUInt32BE(20)];
/** The RGBA of one pixel of a PNG. */
const pixel = (page: Page, b: Buffer, x: number, y: number) =>
  page.evaluate(
    async ([b64, x, y]) => {
      const bytes = Uint8Array.from(atob(b64 as string), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes]));
      const g = new OffscreenCanvas(bmp.width, bmp.height).getContext("2d")!;
      g.drawImage(bmp, 0, 0);
      return [...g.getImageData(x as number, y as number, 1, 1).data];
    },
    [b.toString("base64"), x, y] as const,
  );
const caches_ = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((n) => n.startsWith("models-") && n !== "models-manifests"));

test("oil, watercolour and pixel art need no model and keep the size", async ({ page }) => {
  const hits = await serveModels(page);
  await open(page);
  await drop(page);
  for (const [name, style] of [["Oil", "oil"], ["Watercolour", "watercolour"], ["Pixel art", "pixel"]] as const) {
    await pick(page, name);
    await shows(page, style);
    const file = await save(page);
    expect(file.name).toBe(`scene.${style}.png`);
    expect(pngSize(file.bytes)).toEqual([320, 240]);
  }
  expect(hits).toEqual([]);
});

test("each model style downloads only its own model, after asking", async ({ page }) => {
  test.slow();
  const hits = await serveModels(page);
  await open(page);
  await drop(page);
  const seen: string[] = [];
  for (const [name, style, model] of [["Pen", "pen", "line-pen"], ["Sketch", "sketch", "line-sketch"], ["Comic", "comic", "line-contour"], ["Portrait", "portrait", "portrait"], ["Painters", "painter", "painter"], ["Colourise", "colour", "ddcolor-tiny"]] as const) {
    await pick(page, name);
    await expect(getButton(page)).toBeVisible();
    expect(downloaded(hits)).toEqual(seen);
    await getButton(page).click();
    await shows(page, style);
    seen.push(model);
    expect(downloaded(hits)).toEqual(seen);
    await expect(panel(page).getByRole("alert")).toHaveCount(0);
  }
  // cartoon shares the pen's model: nothing more to ask for or fetch
  await pick(page, "Cartoon");
  await shows(page, "cartoon");
  expect(downloaded(hits)).toEqual(seen);
});

test("the portrait is a 512 square of the frame, and the frame moves with the keys", async ({ page }) => {
  await serveModels(page);
  await open(page);
  await drop(page, 640, 400);
  await apply(page, "Portrait", "portrait");
  expect(pngSize((await save(page)).bytes)).toEqual([512, 512]);
  const before = await result(page).getAttribute("data-state");
  await page.getByTestId("frame").focus();
  await page.keyboard.press("ArrowRight");
  await expect(result(page)).not.toHaveAttribute("data-state", before!, { timeout: 120_000 });
  await shows(page, "portrait");
});

test("strength changes the file without another run", async ({ page }) => {
  const hits = await serveModels(page);
  await open(page);
  await drop(page);
  await apply(page, "Pen", "pen");
  const full = await save(page);
  const state = await result(page).getAttribute("data-state");
  const before = hits.length;
  await panel(page).getByRole("slider", { name: /Strength/ }).fill("40");
  const half = await save(page);
  expect(half.bytes.equals(full.bytes)).toBe(false);
  expect(await result(page).getAttribute("data-state")).toBe(state);
  expect(hits.length).toBe(before);
});

test("quick changes of style end on the last one", async ({ page }) => {
  await open(page);
  await drop(page, 1600, 1200);
  await pick(page, "Oil");
  await pick(page, "Watercolour");
  await pick(page, "Pixel art");
  await shows(page, "pixel");
  await page.waitForTimeout(3000);
  await shows(page, "pixel");
});

test("cancelling a download keeps the picture, leaves no half model and asks again", async ({ page }) => {
  await serveModels(page, { stall: true });
  await open(page);
  await drop(page);
  await pick(page, "Pen");
  await getButton(page).click();
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(getButton(page)).toBeVisible();
  await expect.poll(() => caches_(page)).toEqual([]);
  await expect(result(page)).toHaveAttribute("data-state", "original");
  await pick(page, "Oil");
  await shows(page, "oil");
  await pick(page, "Pen");
  await expect(getButton(page)).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Cancel" })).toHaveCount(0);
});

test("see-through parts stay see-through", async ({ page }) => {
  await open(page);
  const png = Buffer.from(
    await page.evaluate(async () => {
      const c = new OffscreenCanvas(120, 80);
      const g = c.getContext("2d")!;
      g.fillStyle = "#d24";
      g.fillRect(30, 20, 60, 40);
      return [...new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer())];
    }),
  );
  await uploadFiles(page, pngFile("cut.png", png));
  await pick(page, "Oil");
  await shows(page, "oil");
  const file = await save(page);
  expect((await pixel(page, file.bytes, 2, 2))[3]).toBe(0);
  const middle = await pixel(page, file.bytes, 60, 40);
  expect(middle[3]).toBe(255);
  expect(middle[0]!).toBeGreaterThan(middle[2]!);
});

test("a saved model works offline", async ({ page, context }) => {
  await serveModels(page);
  await open(page);
  await drop(page);
  await apply(page, "Pen", "pen");
  await context.setOffline(true);
  await pick(page, "Cartoon");
  await shows(page, "cartoon");
});

test("no request carries picture data", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.method() !== "HEAD" && new URL(r.url()).pathname !== "/api/events") sent.push(`${r.method()} ${r.url()}`);
  });
  await serveModels(page);
  await open(page);
  await drop(page);
  await apply(page, "Painters", "painter");
  await pick(page, "Watercolour");
  await shows(page, "watercolour");
  expect(sent).toEqual([]);
});

test("nothing sticks out of the window", async ({ page }) => {
  await open(page);
  await drop(page, 2400, 1600);
  await pick(page, "Portrait");
  const wide = await panel(page).evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("#mode-panel *")].filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => el.getAttribute("aria-label") ?? el.className),
  );
  expect(wide).toEqual([]);
});

test("opening a picture or choosing a style leaves another download's half cache alone", async ({ page }) => {
  await serveModels(page);
  await open(page);
  // what another tab's download (3D Capture) looks like before it finishes
  await page.evaluate(async () => void (await (await caches.open("models-other")).put("/models/other/part", new Response("x"))));
  await drop(page);
  await pick(page, "Pen");
  await expect(getButton(page)).toBeVisible();
  await pick(page, "Oil");
  await shows(page, "oil");
  await drop(page, 200, 100, "second.png");
  await shows(page, "oil");
  expect(await caches_(page)).toContain("models-other");
});

test("a download survives another picture and a look that needs no model", async ({ page }) => {
  const hits = await serveModels(page, { stall: true });
  await open(page);
  await drop(page);
  await pick(page, "Colourise");
  await getButton(page).click();
  const parts = () => hits.filter((h) => h.includes(".part")).length;
  await expect.poll(parts).toBe(1);
  await drop(page, 200, 100, "second.png");
  await expect(panel(page).getByRole("button", { name: "Cancel" })).toBeVisible();
  await pick(page, "Oil");
  await shows(page, "oil");
  await pick(page, "Colourise");
  await expect(panel(page).getByRole("button", { name: "Cancel" })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(parts()).toBe(1);
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(getButton(page)).toBeVisible();
  await expect.poll(() => caches_(page)).toEqual([]);
});

test("the painters keep the photo's colours, and the painting's own colours are one click without another run", async ({ page }) => {
  const hits = await serveModels(page);
  await open(page);
  await drop(page);
  await apply(page, "Painters", "painter");
  const box = panel(page).getByRole("checkbox", { name: "Colours of the painting" });
  await expect(box).not.toBeChecked();
  const kept = await save(page);
  const state = await result(page).getAttribute("data-state");
  const before = hits.length;
  await box.check();
  await expect(result(page)).not.toHaveAttribute("data-state", state!);
  await shows(page, "painter");
  expect((await save(page)).bytes.equals(kept.bytes)).toBe(false);
  expect(hits.length).toBe(before);
});
