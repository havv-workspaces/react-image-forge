import { expect, test, type Page } from "@playwright/test";
import { photo } from "./capture-helpers";
import { gotoApp } from "./fixtures";

// 3D Capture is behind a build flag: the production build hides its tab. Run this file with
//   VITE_CAPTURE=1 pnpm build && VITE_CAPTURE=1 pnpm exec playwright test capture
test.skip(process.env.VITE_CAPTURE !== "1", "3D Capture is hidden unless the build is made with VITE_CAPTURE=1");

const capturePanel = async (page: Page) => {
  await gotoApp(page);
  await page.getByRole("tab", { name: "3D Capture" }).click();
  await expect(page.getByRole("heading", { name: "Your photos" })).toBeVisible();
};
const items = (page: Page) => page.locator(".capture__photo");
const settled = (page: Page) => page.waitForFunction(() => document.querySelectorAll('.capture__photo[data-level="checking"]').length === 0);

test("the 3D Capture tab is the last one and shows the device check", async ({ page }) => {
  await capturePanel(page);
  const tabs = page.getByRole("tablist", { name: "What do you want to do?" }).getByRole("tab");
  expect((await tabs.allInnerTexts()).at(-1)).toBe("3D Capture");
  await expect(page.getByRole("heading", { name: "Your device" })).toBeVisible();
  await expect(page.locator(".capture__facts")).toBeVisible();
});

test("a sharp photo is accepted and chosen; a blurry one, a tiny one and a broken file are refused", async ({ page }) => {
  await capturePanel(page);
  await page.locator('input[type="file"]:not([accept*=".glb"]):not([accept=".ply"]):not([accept^="video"])').setInputFiles([
    await photo(page, "sharp.jpg", "sharp"),
    await photo(page, "blurry.jpg", "blurry"),
    await photo(page, "tiny.jpg", "tiny"),
    { name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a picture") },
  ]);
  await settled(page);
  await expect(items(page)).toHaveCount(4);
  const sharp = items(page).filter({ hasText: "sharp.jpg" }).first();
  await expect(sharp).toHaveAttribute("data-level", "ok");
  await expect(sharp).toHaveAttribute("data-main", "true");
  await expect(items(page).filter({ hasText: "blurry.jpg" })).toHaveAttribute("data-level", "error");
  await expect(items(page).filter({ hasText: "blurry.jpg" })).toContainText("Too blurry to use");
  await expect(items(page).filter({ hasText: "tiny.jpg" })).toContainText("Too small");
  await expect(items(page).filter({ hasText: "broken.jpg" })).toContainText("could not be read as a picture");
  await expect(page.locator(".capture__summary")).toHaveText("1 of 4 photos can be used");
});

test("at most four photos are kept, and a photo can be removed", async ({ page }) => {
  await capturePanel(page);
  const input = page.locator('input[type="file"]:not([accept*=".glb"]):not([accept=".ply"]):not([accept^="video"])');
  await input.setInputFiles([await photo(page, "a.jpg", "sharp"), await photo(page, "b.jpg", "sharp"), await photo(page, "c.jpg", "sharp"), await photo(page, "d.jpg", "sharp")]);
  await settled(page);
  await input.setInputFiles([await photo(page, "e.jpg", "sharp")]);
  await expect(page.getByText("Only the first 4 photos were added.")).toBeVisible();
  await expect(items(page)).toHaveCount(4);
  await page.getByRole("button", { name: "Remove a.jpg" }).click();
  await expect(items(page)).toHaveCount(3);
});
