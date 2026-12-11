import { expect, test, type Page } from "@playwright/test";
import { backgroundFixture, modelFiles, upscaleFixture } from "./onnx-fixture";
import { bigPng, downloadRow, gotoApp, makeImage, MIME, pngFile, rows, setTarget, uploadFiles, waitSettled } from "./fixtures";

// The service worker would answer (and hide) requests: model and runtime traffic is observed and replaced here.
test.use({ serviceWorkers: "block" });

const BG = "isnet-general-use";
const FAST = "u2netp";
const UP = "realesr-general-x4v3";
const bg = modelFiles(BG, backgroundFixture(1024));
const fast = modelFiles(FAST, backgroundFixture(320));
const up = modelFiles(UP, upscaleFixture());

async function serveModels(page: Page, opts: { tamper?: boolean; stall?: boolean } = {}) {
  const hits: string[] = [];
  await page.context().route(/\/models\//, async (route) => {
    const url = new URL(route.request().url());
    hits.push(url.pathname);
    for (const [id, files] of [[BG, bg], [FAST, fast], [UP, up]] as const) {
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

const tab = (page: Page, name: string) => page.getByRole("tab", { name });
const cards = (page: Page) => page.locator("ul.rows > li.job");
const cacheNames = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith("models-") && k !== "models-manifests"));

/** PNG header facts: size and colour type (6 = RGBA). */
const pngInfo = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20), colorType: b[25] });

async function open(page: Page, mode: "Remove background" | "Upscale") {
  await gotoApp(page);
  await tab(page, mode).click();
  await expect(page.getByRole("tabpanel")).toBeVisible();
}
async function drop(page: Page, name: string, w = 160, h = 120) {
  await uploadFiles(page, pngFile(name, await makeImage(page, MIME.png, w, h)));
}
async function download(page: Page, card: ReturnType<typeof cards>) {
  const [dl] = await Promise.all([page.waitForEvent("download"), card.getByRole("button", { name: /^Download / }).click()]);
  return { name: dl.suggestedFilename(), bytes: (await import("node:fs")).readFileSync(await dl.path()) };
}

test("remove background: a picture dropped in its own area gives a preview and a PNG with alpha, and the Convert list is untouched", async ({ page }) => {
  await serveModels(page);
  await open(page, "Remove background");
  await expect(page.getByRole("tabpanel")).toContainText("Runs on this device");
  await expect(page.getByRole("tabpanel")).toContainText("Apache-2.0");
  await drop(page, "cat.png");
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).first()).toHaveAttribute("data-status", "done", { timeout: 120_000 });
  await expect(cards(page).first().getByRole("img")).toBeVisible();
  const dl = await download(page, cards(page).first());
  expect(dl.name).toBe("cat.nobg.png");
  const info = pngInfo(dl.bytes);
  expect([info.w, info.h]).toEqual([160, 120]);
  expect(info.colorType).toBe(6);
  expect(await cacheNames(page)).toHaveLength(1);
  await tab(page, "Convert").click();
  await expect(rows(page)).toHaveCount(0); // nothing was added to the conversion list
});

test("the fast model is a separate small download and the big one is never touched", async ({ page }) => {
  const hits = await serveModels(page);
  await open(page, "Remove background");
  await page.getByRole("radio", { name: /^Fast/ }).check();
  await drop(page, "cat.png");
  await expect(cards(page).first()).toHaveAttribute("data-status", "done", { timeout: 120_000 });
  expect(hits.some((h) => h.startsWith(`/models/${FAST}/`))).toBe(true);
  expect(hits.some((h) => h.startsWith(`/models/${BG}/`))).toBe(false);
});

test("after a reload the saved model is read from this device: only the small manifest is requested", async ({ page }) => {
  // WebKit (Playwright, Linux CI) asks for the model part again after a reload, where Chromium and Firefox read the saved
  // copy. Not reproducible here (WebKit on Windows cannot run the AI pages at all): to check on a real Safari before
  // claiming the model is kept there.
  test.fixme(test.info().project.name === "webkit", "WebKit re-downloads the model after a reload: to investigate on a real Safari");
  const hits = await serveModels(page);
  await open(page, "Remove background");
  await page.getByRole("radio", { name: /^Fast/ }).check(); // the default depends on the browser (WebGPU), this test must not
  await drop(page, "cat.png");
  await expect(cards(page).first()).toHaveAttribute("data-status", "done", { timeout: 120_000 });
  expect(hits.some((h) => h === fast.partPath)).toBe(true); // the first time it really is downloaded
  hits.length = 0;
  await open(page, "Remove background"); // a fresh page load (the choice is remembered)
  await drop(page, "cat2.png");
  await expect(cards(page).first()).toHaveAttribute("data-status", "done", { timeout: 120_000 });
  expect(hits.filter((h) => h !== `/models/${FAST}/manifest.json`)).toEqual([]);
  expect(await cacheNames(page)).toHaveLength(1); // still one saved copy, not two
});

test("the model choice shows its size before anything is downloaded and is remembered", async ({ page }) => {
  await open(page, "Remove background");
  await expect(page.getByRole("radio", { name: /^Quality \(1\d\d(\.\d)? MB\)/ })).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Fast \(4\.\d MB\)/ })).toBeVisible();
  await page.getByRole("radio", { name: /^Fast/ }).check();
  await page.reload();
  await tab(page, "Remove background").click();
  await expect(page.getByRole("radio", { name: /^Fast/ })).toBeChecked();
});

test("upscale 2x and 4x: results are the original size times the factor", async ({ page }) => {
  await serveModels(page);
  await open(page, "Upscale");
  for (const [i, [factor, w, h]] of ([[2, 80, 60], [4, 160, 120]] as const).entries()) {
    await page.getByRole("radio", { name: `${factor}x` }).check();
    await drop(page, `p${factor}.png`, 40, 30);
    await expect(cards(page)).toHaveCount(i + 1);
    const card = cards(page).nth(i);
    await expect(card).toHaveAttribute("data-status", "done", { timeout: 120_000 });
    const dl = await download(page, card);
    expect(dl.name).toBe(`p${factor}@${factor}x.png`);
    expect([pngInfo(dl.bytes).w, pngInfo(dl.bytes).h]).toEqual([w, h]);
  }
});

test("an enlargement over 16 megapixels is refused with the reason, before any model is requested", async ({ page }) => {
  const hits = await serveModels(page);
  await open(page, "Upscale");
  await uploadFiles(page, pngFile("big.png", bigPng(2100, 2000))); // 4.2 MP: 2x is 16.8 MP
  await expect(cards(page).first()).toHaveAttribute("data-status", "error", { timeout: 60_000 });
  await expect(cards(page).first().getByRole("alert")).toContainText("over 16 megapixels");
  expect(hits).toEqual([]);
});

test("cancelling during the download leaves no model in Cache Storage and no result", async ({ page }) => {
  await serveModels(page, { stall: true });
  await open(page, "Remove background");
  await drop(page, "cat.png");
  await expect(cards(page).first().getByRole("progressbar")).toBeVisible();
  await cards(page).first().getByRole("button", { name: "Cancel" }).click();
  await expect(cards(page).first()).toHaveAttribute("data-status", "cancelled");
  await expect(cards(page).first().getByRole("img")).toHaveCount(0);
  // the page removes the half-finished entry right after the worker is stopped: wait for that, do not race it
  await expect.poll(() => cacheNames(page)).toEqual([]);
});

test("a model that fails its integrity check is refused and discarded", async ({ page }) => {
  await serveModels(page, { tamper: true });
  await open(page, "Remove background");
  await drop(page, "cat.png");
  await expect(cards(page).first().getByRole("alert")).toContainText("integrity check", { timeout: 60_000 });
  expect(await cacheNames(page)).toEqual([]);
});

test("after one run the model works without the network", async ({ page }) => {
  await serveModels(page);
  await open(page, "Remove background");
  await drop(page, "a.png");
  await expect(cards(page).first()).toHaveAttribute("data-status", "done", { timeout: 120_000 });
  await page.context().unroute(/\/models\//);
  await page.context().route(/\/models\//, (route) => route.abort());
  await drop(page, "b.png");
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).nth(1)).toHaveAttribute("data-status", "done", { timeout: 120_000 });
});

test("removing a result frees its preview URL", async ({ page }) => {
  await serveModels(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __revoked: string[] };
    w.__revoked = [];
    const orig = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = (u: string) => {
      w.__revoked.push(u);
      orig(u);
    };
  });
  await open(page, "Remove background");
  await drop(page, "cat.png");
  await expect(cards(page).first()).toHaveAttribute("data-status", "done", { timeout: 120_000 });
  const url = await cards(page).first().getByRole("img").getAttribute("src");
  await cards(page).first().getByRole("button", { name: /^Remove / }).click();
  await expect(cards(page)).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __revoked: string[] }).__revoked)).toContain(url);
});

test("the AI areas and the Convert list are independent: a converted file stays when AI mode is used", async ({ page }) => {
  await serveModels(page);
  await gotoApp(page);
  await setTarget(page, "png");
  await uploadFiles(page, pngFile("keep.png", await makeImage(page, MIME.png, 64, 64)));
  await waitSettled(page, 1);
  await tab(page, "Remove background").click();
  await drop(page, "cat.png");
  await expect(cards(page).first()).toHaveAttribute("data-status", "done", { timeout: 120_000 });
  await tab(page, "Convert").click();
  await expect(rows(page)).toHaveCount(1);
  expect((await downloadRow(page, 0)).name).toBe("keep.png");
});

test("Clear in one AI mode leaves the other mode's results alone", async ({ page }) => {
  await serveModels(page);
  await open(page, "Remove background");
  await drop(page, "cat.png");
  await expect(cards(page).first()).toHaveAttribute("data-status", "done", { timeout: 120_000 });
  await tab(page, "Upscale").click();
  await drop(page, "p.png", 40, 30);
  await expect(cards(page).first()).toHaveAttribute("data-status", "done", { timeout: 120_000 });
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(cards(page)).toHaveCount(0);
  await tab(page, "Remove background").click();
  await expect(cards(page)).toHaveCount(1); // the cut-out is still there
});

test("a cancelled job gives its place to the next one only after it stopped, and the queue carries on", async ({ page }) => {
  await serveModels(page);
  await open(page, "Remove background");
  await uploadFiles(page, [pngFile("a.png", await makeImage(page, MIME.png, 160, 120)), pngFile("b.png", await makeImage(page, MIME.png, 160, 120))]);
  await expect(cards(page)).toHaveCount(2);
  await cards(page).first().getByRole("button", { name: "Cancel" }).click();
  await expect(cards(page).first()).toHaveAttribute("data-status", "cancelled");
  await expect(cards(page).nth(1)).toHaveAttribute("data-status", "done", { timeout: 120_000 });
});
