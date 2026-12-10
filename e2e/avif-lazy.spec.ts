import { expect, test } from "@playwright/test";
import { gotoApp, makeImage, MIME, pngFile, rows, setTarget, uploadFiles, waitSettled } from "./fixtures";

const avifAsset = /image_forge_avif/;

// The offline worker would answer (and hide) these requests from the network: they are observed and blocked here.
test.use({ serviceWorkers: "block" });

test("the AVIF encoder is not downloaded until someone converts to AVIF", async ({ page }) => {
  // context.route also sees the requests made by the conversion workers (page.on("request") does not)
  const urls: string[] = [];
  await page.context().route(avifAsset, (route) => {
    urls.push(route.request().url());
    return route.continue();
  });
  await gotoApp(page);
  await setTarget(page, "jpeg");
  await uploadFiles(page, pngFile("a.png", await makeImage(page, MIME.png, 64, 64)));
  await waitSettled(page, 1);
  expect(urls, "no AVIF asset for a JPEG conversion").toEqual([]);

  // the row is converted again for its new target; wait for the encoder download, then for the result
  await rows(page).nth(0).getByRole("combobox").selectOption("avif");
  await expect.poll(() => urls.map((u) => u.split("/").pop()), { timeout: 60_000 }).toEqual(expect.arrayContaining([expect.stringMatching(/\.wasm$/)]));
  await expect(rows(page).nth(0)).toHaveAttribute("data-status", "done", { timeout: 120_000 });
  await expect(rows(page).nth(0).locator(".status")).toContainText(/AVIF|→/);
});

test("an encoder that cannot be loaded gives a clear error instead of hanging, and a retry works", async ({ page }) => {
  await gotoApp(page);
  const block = (route: import("@playwright/test").Route) => route.abort();
  await page.context().route(avifAsset, block);
  await setTarget(page, "avif");
  await uploadFiles(page, pngFile("a.png", await makeImage(page, MIME.png, 64, 64)));
  await expect(rows(page).nth(0)).toHaveAttribute("data-status", "error", { timeout: 60_000 });
  await expect(rows(page).nth(0)).toContainText("Reconnect to the internet");

  // back online: the same row is converted again (a fresh worker imports the package again)
  await page.context().unroute(avifAsset, block);
  const select = rows(page).nth(0).getByRole("combobox");
  await select.selectOption("jpeg");
  await expect(rows(page).nth(0)).toHaveAttribute("data-status", "done", { timeout: 60_000 });
  await select.selectOption("avif");
  await expect(rows(page).nth(0)).toHaveAttribute("data-status", "done", { timeout: 120_000 });
});
