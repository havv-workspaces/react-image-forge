import { expect, test } from "@playwright/test";
import { downloadRow, gotoApp, makeImage, MIME, rows, setTarget, uploadFiles, waitSettled } from "./fixtures";

const targetField = (page: import("@playwright/test").Page) => page.getByLabel("Target size (KB)");

test("a JPEG target size is honoured and the field only shows for JPEG and WebP", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "png");
  await expect(targetField(page)).toHaveCount(0);
  await setTarget(page, "jpeg");
  await targetField(page).fill("40");
  await uploadFiles(page, { name: "noisy.png", mimeType: MIME.png, buffer: await makeImage(page, MIME.png, 640, 480) });
  await waitSettled(page, 1);
  const dl = await downloadRow(page, 0);
  expect(dl.bytes.subarray(0, 2).toString("hex")).toBe("ffd8");
  expect(dl.bytes.length).toBeLessThanOrEqual(40 * 1024);
  expect(dl.bytes.length).toBeGreaterThan(20 * 1024); // the highest quality that fits, not the smallest
  await expect(rows(page).nth(0).locator(".notice")).toHaveCount(0);
});

test("an impossible target returns the smallest result with a notice", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "jpeg");
  await targetField(page).fill("1");
  await uploadFiles(page, { name: "big.png", mimeType: MIME.png, buffer: await makeImage(page, MIME.png, 1200, 900) });
  await waitSettled(page, 1);
  await expect(rows(page).nth(0).locator(".notice")).toContainText("target size could not be reached");
});

test("a WebP target is met, or the lossless fallback notice explains why not", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "webp");
  await targetField(page).fill("10");
  await uploadFiles(page, { name: "noisy.png", mimeType: MIME.png, buffer: await makeImage(page, MIME.png, 640, 480) });
  await waitSettled(page, 1);
  const notice = rows(page).nth(0).locator(".notice");
  if ((await notice.count()) === 0) {
    const dl = await downloadRow(page, 0);
    expect(dl.bytes.length).toBeLessThanOrEqual(10 * 1024);
  } else {
    await expect(notice).toContainText(/lossless WebP|target size/);
  }
});
