import { expect, test, type Page } from "@playwright/test";
import { gotoApp, makeImage, MIME, pngFile, rows, setTarget, uploadFiles, waitSettled } from "./fixtures";

const tabs = (page: Page) => page.getByRole("tablist", { name: "What do you want to do?" }).getByRole("tab");

test("the mode bar has four tabs and Convert is the first one shown", async ({ page }) => {
  await gotoApp(page);
  expect(await tabs(page).evaluateAll((els) => els.map((e) => e.textContent?.trim()))).toEqual(["Convert", "Edit", "Remove background", "Upscale"]);
  await expect(tabs(page).first()).toHaveAttribute("aria-selected", "true");
});

test("switching modes keeps the conversion list", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "png");
  await uploadFiles(page, [pngFile("a.png", await makeImage(page, MIME.png, 48, 48)), pngFile("b.png", await makeImage(page, MIME.png, 48, 48))]);
  await waitSettled(page, 2);
  for (const name of ["Remove background", "Upscale", "Edit", "Convert"]) await tabs(page).filter({ hasText: name }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toHaveAttribute("data-status", "done");
});

test("Edit mode puts an Edit button in each row and the row menu no longer holds AI or edit entries", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "png");
  await uploadFiles(page, pngFile("a.png", await makeImage(page, MIME.png, 48, 48)));
  await waitSettled(page, 1);
  await expect(rows(page).first().getByRole("button", { name: /^Edit / })).toHaveCount(0); // Convert mode: no Edit button
  await rows(page).first().getByRole("button", { name: /^More actions for/ }).click();
  const items = await page.getByRole("menuitem").evaluateAll((els) => els.map((e) => e.textContent?.trim()));
  expect(items).toEqual(["Inspect file", "Compare before and after", "Download without metadata"]);
  expect(items.join("|")).not.toMatch(/Remove background|Upscale|Edit picture/);
  await page.keyboard.press("Escape");
  await tabs(page).filter({ hasText: "Edit" }).click();
  await rows(page).first().getByRole("button", { name: /^Edit / }).click();
  await expect(page.getByRole("dialog", { name: "Edit picture" })).toBeVisible();
});

test("arrow keys move between the tabs, wrap around, and Home/End jump", async ({ page }) => {
  await gotoApp(page);
  await tabs(page).first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(tabs(page).nth(3)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(tabs(page).first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(tabs(page).nth(3)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(tabs(page).first()).toHaveAttribute("aria-selected", "true");
});

test("the panel is labelled by the selected tab", async ({ page }) => {
  await gotoApp(page);
  await tabs(page).filter({ hasText: "Upscale" }).click();
  await expect(page.getByRole("tabpanel", { name: "Upscale" })).toBeVisible();
});
