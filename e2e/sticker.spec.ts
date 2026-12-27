import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { backgroundFixture, modelFiles } from "./onnx-fixture";
import { gotoApp, makeImage, MIME, pngFile, uploadFiles } from "./fixtures";

// The service worker would answer (and hide) requests: model and runtime traffic is observed and replaced here.
test.use({ serviceWorkers: "block" });

const MODELS = [
  ["isnet-general-use", modelFiles("isnet-general-use", backgroundFixture(1024))],
  ["u2netp", modelFiles("u2netp", backgroundFixture(320))],
] as const;

async function serveModels(page: Page) {
  const hits: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (/^\/(models|ort)\//.test(path)) hits.push(path);
  });
  await page.context().route(/\/models\//, async (route) => {
    const path = new URL(route.request().url()).pathname;
    for (const [id, files] of MODELS) {
      if (path === `/models/${id}/manifest.json`) return route.fulfill({ contentType: "application/json", body: files.manifest });
      if (path === files.partPath) return route.fulfill({ contentType: "application/octet-stream", body: Buffer.from(files.part) });
    }
    return route.fulfill({ status: 404, body: "no" });
  });
  return hits;
}

const cards = (page: Page) => page.locator("ul.rows > li.job");
const ready = (card: ReturnType<typeof cards>) => expect(card).toHaveAttribute("data-status", "done", { timeout: 120_000 });
const panel = (page: Page) => page.getByRole("tabpanel");
const choose = (page: Page, name: string) => panel(page).getByRole("radio", { name, exact: true }).check();

type Saved = { saved?: { name: string; blob: Blob } };

// Firefox under automation: after one saved .webp it opens the file in a tab and the app's page stops taking clicks
// (see downloadRow in fixtures.ts). These tests save several times on one page, so there the file is taken from
// the page as it is handed to the browser.
test.beforeEach(async ({ page, browserName }) => {
  if (browserName !== "firefox") return;
  await page.addInitScript(() => {
    const blobs = new Map<string, Blob>();
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b: Blob) => {
      const url = create(b);
      blobs.set(url, b);
      return url;
    };
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download) return click.call(this);
      (window as unknown as Saved).saved = { name: this.download, blob: blobs.get(this.href)! };
    };
  });
});

async function open(page: Page) {
  await gotoApp(page);
  await page.getByRole("tab", { name: "Sticker" }).click();
}
async function drop(page: Page, name = "cat.png", w = 160, h = 120) {
  await uploadFiles(page, pngFile(name, await makeImage(page, MIME.png, w, h)));
}
async function download(page: Page, card: ReturnType<typeof cards>) {
  if (page.context().browser()!.browserType().name() === "firefox") {
    await page.evaluate(() => delete (window as unknown as Saved).saved);
    await card.getByRole("button", { name: /^Download / }).click();
    const file = await page.evaluate(async () => {
      const { name, blob } = (window as unknown as Saved).saved!;
      return { name, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) };
    });
    return { name: file.name, bytes: Buffer.from(file.bytes) };
  }
  const [dl] = await Promise.all([page.waitForEvent("download"), card.getByRole("button", { name: /^Download / }).click()]);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
}
const pngSize = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20), colorType: b[25] });
/** Size of any picture the browser can read. */
const sizeOf = (page: Page, b: Buffer) =>
  page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes]));
    return { w: bmp.width, h: bmp.height };
  }, b.toString("base64"));

test("keeping the whole picture requests no model and no runtime", async ({ page }) => {
  const hits = await serveModels(page);
  await open(page);
  await choose(page, "Keep the whole picture");
  await drop(page);
  await ready(cards(page).first());
  expect(hits).toEqual([]);
});

test("each platform gives its size, type and name", async ({ page }) => {
  await open(page);
  await choose(page, "Keep the whole picture");
  await drop(page, "cat.png", 640, 480);
  const card = cards(page).first();
  for (const [name, max] of [["Telegram", 512_000], ["WhatsApp", 100_000]] as const) {
    await choose(page, name);
    await ready(card);
    await expect(card).toContainText(`Meets ${name} requirements`);
    const dl = await download(page, card);
    expect(dl.name).toBe(`cat.${name.toLowerCase()}.webp`);
    expect(dl.bytes.subarray(8, 12).toString()).toBe("WEBP");
    expect(dl.bytes.length).toBeLessThanOrEqual(max);
    expect(await sizeOf(page, dl.bytes)).toEqual({ w: 512, h: 512 });
  }
  for (const name of ["Facebook", "Instagram"]) {
    await choose(page, name);
    await ready(card);
    await expect(card).toContainText("Transparent PNG");
    await expect(card).not.toContainText("requirements");
    const dl = await download(page, card);
    expect(dl.name).toBe(`cat.${name.toLowerCase()}.png`);
    const info = pngSize(dl.bytes);
    expect(Math.max(info.w, info.h)).toBe(1080);
    expect(info.colorType).toBe(6);
  }
});

test("cutting runs the model once; changing outline or platform does not", async ({ page }) => {
  const hits = await serveModels(page);
  await open(page);
  await panel(page).getByRole("radio", { name: /^Fast/ }).check();
  await drop(page);
  const card = cards(page).first();
  await ready(card);
  const first = await download(page, card);
  await panel(page).getByRole("slider", { name: /White outline/ }).fill("20");
  await ready(card);
  const second = await download(page, card);
  expect(second.bytes.equals(first.bytes)).toBe(false);
  await choose(page, "Instagram");
  await ready(card);
  expect(hits.filter((h) => h.includes(".part")).length).toBe(1);
  await page.getByRole("tab", { name: "Upscale" }).click();
  await expect(cards(page)).toHaveCount(0); // a sticker job never appears in Upscale
  await page.getByRole("tab", { name: "Sticker" }).click();
  await ready(cards(page).first()); // the sticker survived the tab change
});

test("a picture without a subject says so", async ({ page }) => {
  await serveModels(page);
  await open(page);
  const flat = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    g.fillStyle = "#808080";
    g.fillRect(0, 0, 64, 64);
    return c.toDataURL("image/png").split(",")[1]!;
  });
  await uploadFiles(page, pngFile("flat.png", Buffer.from(flat, "base64")));
  await expect(cards(page).first()).toContainText("No subject was found", { timeout: 120_000 });
});

test("an unreadable file fails alone", async ({ page }) => {
  await open(page);
  await choose(page, "Keep the whole picture");
  await uploadFiles(page, [pngFile("bad.png", Buffer.from("not a picture")), pngFile("good.png", await makeImage(page, MIME.png, 64, 64))]);
  await expect(cards(page).nth(0)).toHaveAttribute("data-status", "error");
  await ready(cards(page).nth(1));
});

test("a rotated phone photo comes out upright", async ({ page }) => {
  await open(page);
  await choose(page, "Keep the whole picture");
  await choose(page, "Instagram");
  const jpeg = await makeImage(page, MIME.jpeg, 400, 200);
  // APP1 "Exif" with one IFD0 entry: orientation (0x0112) = 6, rotate 90 degrees clockwise
  const tiff = Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
  const body = Buffer.concat([Buffer.from("Exif\0\0", "binary"), tiff]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, body.length + 2]), body]);
  const rotated = Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
  await uploadFiles(page, { name: "phone.jpg", mimeType: MIME.jpeg, buffer: rotated });
  await ready(cards(page).first());
  const info = pngSize((await download(page, cards(page).first())).bytes);
  expect(info.h).toBeGreaterThan(info.w);
});

test("the tab works with the keyboard alone", async ({ page }) => {
  await gotoApp(page);
  await page.getByRole("tab", { name: "Convert" }).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Sticker" })).toHaveAttribute("aria-selected", "true");
  await panel(page).getByRole("radio", { name: "Cut out the subject" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(panel(page).getByRole("radio", { name: "Keep the whole picture" })).toBeChecked();
  await panel(page).getByRole("slider", { name: /White outline/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(panel(page).getByRole("slider", { name: /White outline/ })).toHaveValue("9");
});

test("a saved model still cuts offline", async ({ page, context }) => {
  await serveModels(page);
  await open(page);
  await drop(page, "one.png");
  await ready(cards(page).first());
  await context.setOffline(true);
  await drop(page, "two.png");
  await ready(cards(page).nth(1));
});

test("switching to the whole picture stops the cut under way", async ({ page }) => {
  let stalled = false;
  await serveModels(page);
  await page.context().route(/\/models\/[^/]+\/p\//, async (route) => {
    if (stalled) return route.fallback();
    stalled = true; // the first download is never answered
  });
  await open(page);
  await drop(page);
  await expect.poll(() => stalled).toBe(true);
  await choose(page, "Keep the whole picture");
  await ready(cards(page).first());
  await choose(page, "Cut out the subject");
  await ready(cards(page).first()); // a new cut: the old one does not hold the queue
});

test("choosing another model cuts the pictures again", async ({ page }) => {
  const hits = await serveModels(page);
  await open(page);
  await panel(page).getByRole("radio", { name: /^Fast/ }).check();
  await drop(page);
  await ready(cards(page).first());
  await panel(page).getByRole("radio", { name: /^Quality/ }).check();
  await expect.poll(() => hits.some((h) => h.startsWith("/models/isnet-general-use/") && h.includes(".part"))).toBe(true);
  await ready(cards(page).first());
});
