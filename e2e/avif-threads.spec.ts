import { expect, test, type Page } from "@playwright/test";
import { preview, type PreviewServer } from "vite";
import type { AddressInfo } from "node:net";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { downloadRow, gotoApp, magic, makeImage, MIME, pngFile, rows, setTarget, uploadFiles } from "./fixtures";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hasThreadsPackage = fs.existsSync(path.join(root, "vendor", "avif-mt", "image_forge_avif_mt.js"));
const mtAsset = /image_forge_avif_mt/;
const stAsset = /image_forge_avif(_bg)?[.-].*\.(wasm|js)$|image_forge_avif\.js/;

// Service workers answer (and hide) requests from the network: these specs observe the requests themselves.
test.use({ serviceWorkers: "block" });
test.skip(!hasThreadsPackage, "this build has no vendor/avif-mt (a release before v0.3.0, or a local Rust build without pkg-mt)");

// Against a deployed Worker or `wrangler dev` (PLAYWRIGHT_BASE_URL) the real headers apply, Trusted Types and the CSP
// included. Otherwise the built `dist/` (a dev server cannot do this: the pool's blob workers would fetch
// Vite-transformed code) on a throwaway preview server on a random port (never 5173) that sends the isolation headers.
const external = process.env.PLAYWRIGHT_BASE_URL?.trim();
let server: PreviewServer | undefined;
let origin = external ?? "";

test.beforeAll(async () => {
  if (external) return;
  server = await preview({
    root,
    configFile: path.join(root, "vite.config.ts"),
    logLevel: "silent",
    preview: {
      host: "127.0.0.1",
      port: 0,
      strictPort: false,
      headers: { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "Cross-Origin-Resource-Policy": "same-origin" },
    },
  });
  origin = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
});
test.afterAll(async () => {
  await new Promise<void>((resolve) => (server ? server.httpServer.close(() => resolve()) : resolve()));
});

async function convertToAvif(page: Page, requests: string[], { blockThreads = false } = {}) {
  // one handler: a later route would shadow an earlier one
  await page.context().route(/image_forge_avif/, (route) => {
    requests.push(route.request().url());
    return blockThreads && mtAsset.test(route.request().url()) ? route.abort() : route.continue();
  });
  await page.goto(origin + "/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  test.skip((await page.evaluate(() => navigator.hardwareConcurrency)) <= 2, "needs more than two cores");
  await setTarget(page, "avif");
  await uploadFiles(page, pngFile("a.png", await makeImage(page, MIME.png, 96, 96)));
  await expect(rows(page).nth(0)).toHaveAttribute("data-status", "done", { timeout: 120_000 });
  const dl = await downloadRow(page, 0);
  expect(magic.avif(dl.bytes)).toBe(true);
}

test("an isolated page with several cores encodes AVIF with the threads package", async ({ page }) => {
  const requests: string[] = [];
  await convertToAvif(page, requests);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(requests.some((u) => mtAsset.test(u) && u.endsWith(".wasm"))).toBe(true);
  expect(requests.some((u) => !mtAsset.test(u) && stAsset.test(u) && u.endsWith(".wasm")), "the single-thread package is not needed").toBe(false);
});

test("if the threads package cannot be loaded the single-thread package encodes instead", async ({ page }) => {
  const requests: string[] = [];
  await convertToAvif(page, requests, { blockThreads: true });
  expect(requests.some((u) => !mtAsset.test(u) && u.endsWith(".wasm"))).toBe(true);
});

test("a page that is not isolated never fetches the threads package", async ({ page }) => {
  test.skip(!!external, "the deployed page is always isolated");
  const requests: string[] = [];
  await page.context().route(/image_forge_avif/, (route) => {
    requests.push(route.request().url());
    return route.continue();
  });
  await gotoApp(page); // vite preview (playwright baseURL): no isolation headers
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
  await setTarget(page, "avif");
  await uploadFiles(page, pngFile("a.png", await makeImage(page, MIME.png, 96, 96)));
  await expect(rows(page).nth(0)).toHaveAttribute("data-status", "done", { timeout: 120_000 });
  expect(requests.some((u) => mtAsset.test(u))).toBe(false);
  expect(requests.some((u) => u.endsWith(".wasm"))).toBe(true);
});
