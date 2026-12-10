import { expect, test, type Page } from "@playwright/test";
import { backgroundFixture, modelFiles, upscaleFixture } from "./onnx-fixture";
import { bigPng, downloadRow, gotoApp, makeImage, MIME, pngFile, rows, setTarget, uploadFiles, waitSettled } from "./fixtures";

// The service worker would answer (and hide) requests: model and runtime traffic is observed and replaced here.
test.use({ serviceWorkers: "block" });

const BG = "isnet-general-use";
const UP = "realesr-general-x4v3";
const bg = modelFiles(BG, backgroundFixture());
const up = modelFiles(UP, upscaleFixture());

async function serveModels(page: Page, opts: { tamper?: boolean; stall?: boolean } = {}) {
  const hits: string[] = [];
  await page.context().route(/\/models\//, async (route) => {
    const url = new URL(route.request().url());
    hits.push(url.pathname);
    for (const [id, files] of [[BG, bg], [UP, up]] as const) {
      if (url.pathname === `/models/${id}/manifest.json`) return route.fulfill({ contentType: "application/json", body: files.manifest });
      if (url.pathname === files.partPath) {
        if (opts.stall) return; // never answered: the download is still running when the test cancels it
        const body = Buffer.from(files.part);
        if (opts.tamper) body[body.length - 1] ^= 0xff;
        return route.fulfill({ contentType: "application/octet-stream", body });
      }
    }
    return route.fulfill({ status: 404, body: "no" });
  });
  return hits;
}

const menu = (page: Page, i = 0) => rows(page).nth(i).getByRole("button", { name: /^More actions for/ });
async function openAi(page: Page, item: string) {
  await menu(page).click();
  await page.getByRole("menuitem", { name: item }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
}
const startButton = (page: Page) => page.getByRole("dialog").getByRole("button", { name: "Start" });
const cacheNames = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith("models-") && k !== "models-manifests"));

/** PNG header facts: size and colour type (6 = RGBA). */
const pngInfo = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20), colorType: b[25] });

async function add(page: Page, w = 160, h = 120) {
  await gotoApp(page);
  await setTarget(page, "png"); // the result follows the chosen output format (PNG or WebP)
  await uploadFiles(page, pngFile("cat.png", await makeImage(page, MIME.png, w, h)));
  await waitSettled(page, 1);
}

test("remove background: the sheet says what is downloaded, the result joins the list as a PNG with alpha", async ({ page }) => {
  await serveModels(page);
  await add(page);
  await openAi(page, "Remove background");
  await expect(page.getByRole("dialog")).toContainText("Runs on this device");
  await expect(page.getByRole("dialog")).toContainText("Apache-2.0");
  await expect(page.getByRole("dialog")).toContainText(/170(\.\d)? MB|171(\.\d)? MB|178(\.\d)? MB/);
  await startButton(page).click();
  await expect(rows(page)).toHaveCount(2, { timeout: 120_000 });
  await expect(rows(page).nth(1)).toContainText("cat.nobg.png");
  await expect(rows(page).nth(1)).toHaveAttribute("data-status", "done", { timeout: 60_000 });
  const dl = await downloadRow(page, 1);
  expect(dl.name).toBe("cat.nobg.png");
  const info = pngInfo(dl.bytes);
  expect([info.w, info.h]).toEqual([160, 120]);
  expect(info.colorType).toBe(6); // RGBA: the cut-out has an alpha channel
  expect(await cacheNames(page)).toHaveLength(1);
});

test("upscale 2x and 4x: the result is the original size times the factor", async ({ page }) => {
  await serveModels(page);
  await add(page, 40, 30);
  for (const [factor, w, h] of [[2, 80, 60], [4, 160, 120]] as const) {
    await openAi(page, "Upscale 2x or 4x");
    await page.getByRole("dialog").getByRole("radio", { name: `${factor}x` }).check();
    await startButton(page).click();
    const count = factor === 2 ? 2 : 3;
    await expect(rows(page)).toHaveCount(count, { timeout: 120_000 });
    const last = rows(page).nth(count - 1);
    await expect(last).toContainText(`cat@${factor}x.png`);
    await expect(last).toHaveAttribute("data-status", "done", { timeout: 60_000 });
    const info = pngInfo((await downloadRow(page, count - 1)).bytes);
    expect([info.w, info.h]).toEqual([w, h]);
  }
});

test("an enlargement over 16 megapixels is refused with the reason, before anything is downloaded", async ({ page }) => {
  const hits = await serveModels(page);
  await gotoApp(page);
  await uploadFiles(page, pngFile("big.png", bigPng(2100, 2000))); // 4.2 MP: 2x is 16.8 MP
  await waitSettled(page, 1, 120_000);
  await openAi(page, "Upscale 2x or 4x");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("over 16 megapixels");
  await expect(startButton(page)).toBeDisabled();
  expect(hits).toEqual([]);
});

test("cancelling during the download leaves no model in Cache Storage and the page stays usable", async ({ page }) => {
  await serveModels(page, { stall: true });
  await add(page);
  await openAi(page, "Remove background");
  await startButton(page).click();
  await expect(page.getByRole("dialog").getByRole("progressbar")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(await cacheNames(page)).toEqual([]);
  await expect(rows(page)).toHaveCount(1);
});

test("a model that fails its integrity check is refused and discarded", async ({ page }) => {
  await serveModels(page, { tamper: true });
  await add(page);
  await openAi(page, "Remove background");
  await startButton(page).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("integrity check", { timeout: 60_000 });
  expect(await cacheNames(page)).toEqual([]);
  await expect(rows(page)).toHaveCount(1);
});

test("after one run the model works without the network", async ({ page }) => {
  await serveModels(page);
  await add(page);
  await openAi(page, "Remove background");
  await startButton(page).click();
  await expect(rows(page)).toHaveCount(2, { timeout: 120_000 });
  await expect(rows(page).nth(1)).toHaveAttribute("data-status", "done", { timeout: 60_000 });
  // network down for everything under /models
  await page.context().unroute(/\/models\//);
  await page.context().route(/\/models\//, (route) => route.abort());
  await openAi(page, "Remove background");
  await startButton(page).click();
  await expect(rows(page)).toHaveCount(3, { timeout: 120_000 });
  await expect(rows(page).nth(2)).toHaveAttribute("data-status", "done", { timeout: 60_000 });
});
