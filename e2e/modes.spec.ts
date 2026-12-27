import { expect, test, type Page } from "@playwright/test";
import { gotoApp, makeImage, MIME, pngFile, rows, setTarget, uploadFiles, waitSettled } from "./fixtures";

const tabs = (page: Page) => page.getByRole("tablist", { name: "What do you want to do?" }).getByRole("tab");

test("the mode bar has six tabs and Convert is the first one shown", async ({ page }) => {
  await gotoApp(page);
  expect(await tabs(page).evaluateAll((els) => els.map((e) => e.textContent?.trim()))).toEqual(["Convert", "Edit", "Remove background", "Remove object", "Sticker", "Upscale"]);
  await expect(tabs(page).first()).toHaveAttribute("aria-selected", "true");
});

test("the header links to audio-forge and marks this tool as the current one", async ({ page }) => {
  await gotoApp(page);
  const tools = page.getByRole("navigation", { name: "Tools" });
  await expect(tools.getByRole("link", { name: "Audio" })).toHaveAttribute("href", "https://audio-forge.havv-tools.workers.dev/");
  await expect(tools.getByText("Image", { exact: true })).toHaveAttribute("aria-current", "page");
});

test("switching modes keeps the conversion list", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "png");
  await uploadFiles(page, [pngFile("a.png", await makeImage(page, MIME.png, 48, 48)), pngFile("b.png", await makeImage(page, MIME.png, 48, 48))]);
  await waitSettled(page, 2);
  for (const name of ["Remove background", "Remove object", "Sticker", "Upscale", "Edit", "Convert"]) await tabs(page).filter({ hasText: name }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toHaveAttribute("data-status", "done");
});

test("the row menu in Convert holds no AI or edit entries and no Edit button", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "png");
  await uploadFiles(page, pngFile("a.png", await makeImage(page, MIME.png, 48, 48)));
  await waitSettled(page, 1);
  await expect(rows(page).first().getByRole("button", { name: /^Edit / })).toHaveCount(0);
  await rows(page).first().getByRole("button", { name: /^More actions for/ }).click();
  const items = await page.getByRole("menuitem").evaluateAll((els) => els.map((e) => e.textContent?.trim()));
  expect(items).toEqual(["Inspect file", "Compare before and after", "Download without metadata"]);
  expect(items.join("|")).not.toMatch(/Remove background|Upscale|Edit picture/);
});

test("Edit is its own area: its own drop zone and list, no conversion options, an Edit button per picture", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "png");
  await uploadFiles(page, pngFile("conv.png", await makeImage(page, MIME.png, 48, 48)));
  await waitSettled(page, 1);

  await tabs(page).filter({ hasText: "Edit" }).click();
  await expect(rows(page)).toHaveCount(0); // the Convert picture is not in the Edit list
  await expect(page.getByText("Your edited pictures will appear here")).toBeVisible();
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByLabel("Save as")).toHaveValue("keep");
  for (const gone of ["Convert all to", "Target size (KB)", "Resize"]) await expect(panel.getByLabel(gone)).toHaveCount(0);

  await uploadFiles(page, pngFile("edit.png", await makeImage(page, MIME.png, 48, 48)));
  await waitSettled(page, 1);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().getByRole("combobox")).toHaveCount(0); // no per-row format picker
  await rows(page).first().getByRole("button", { name: /^Edit / }).click();
  await expect(page.getByRole("dialog", { name: "Edit picture" })).toBeVisible();
  await page.keyboard.press("Escape");

  await tabs(page).filter({ hasText: "Convert" }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("conv.png"); // Convert still has only its own file
  await expect(page.getByRole("tabpanel").getByLabel("Convert all to")).toBeVisible();
});

test("Clear in Edit leaves the Convert list alone", async ({ page }) => {
  await gotoApp(page);
  await uploadFiles(page, pngFile("conv.png", await makeImage(page, MIME.png, 48, 48)));
  await waitSettled(page, 1);
  await tabs(page).filter({ hasText: "Edit" }).click();
  await uploadFiles(page, pngFile("edit.png", await makeImage(page, MIME.png, 48, 48)));
  await waitSettled(page, 1);
  await page.getByRole("button", { name: /^Clear all/ }).click();
  await expect(rows(page)).toHaveCount(0);
  await tabs(page).filter({ hasText: "Convert" }).click();
  await expect(rows(page)).toHaveCount(1);
});

test("arrow keys move between the tabs, wrap around, and Home/End jump", async ({ page }) => {
  await gotoApp(page);
  await tabs(page).first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(tabs(page).last()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(tabs(page).first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(tabs(page).last()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(tabs(page).first()).toHaveAttribute("aria-selected", "true");
});

test("the panel is labelled by the selected tab", async ({ page }) => {
  await gotoApp(page);
  await tabs(page).filter({ hasText: "Upscale" }).click();
  await expect(page.getByRole("tabpanel", { name: "Upscale" })).toBeVisible();
});
