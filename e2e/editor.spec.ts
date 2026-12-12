import { expect, test, type Page } from "@playwright/test";
import { downloadRow, gotoApp, makeImage, MIME, pngFile, rows, uploadFiles, waitSettled } from "./fixtures";

const W = 320;
const H = 240;

/** Width, height and mean brightness (0..255) of an image, decoded in the page. */
async function look(page: Page, bytes: Buffer, type = "image/png") {
  return page.evaluate(
    async ([b64, type]) => {
      const bin = atob(b64 as string);
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([u], { type: type as string }));
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const ctx = c.getContext("2d")!;
      ctx.drawImage(bmp, 0, 0);
      const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += (d[i]! + d[i + 1]! + d[i + 2]!) / 3;
      return { w: bmp.width, h: bmp.height, mean: sum / (d.length / 4) };
    },
    [bytes.toString("base64"), type] as const,
  );
}

const modeTab = (page: Page, name: string) => page.getByRole("tab", { name });
const menu = (page: Page) => rows(page).nth(0).getByRole("button", { name: /^Edit / }); // the Edit button of the row (Edit mode)
const dialog = (page: Page) => page.getByRole("dialog", { name: "Edit picture" });
const slider = (page: Page, name: string) => dialog(page).getByRole("slider", { name: new RegExp(`^${name}`) });

async function openEditor(page: Page) {
  await modeTab(page, "Edit").click();
  await menu(page).click();
  await expect(slider(page, "Exposure")).toBeVisible({ timeout: 30_000 });
}

async function addPicture(page: Page, name = "photo.png") {
  const png = await makeImage(page, MIME.png, W, H);
  await uploadFiles(page, pngFile(name, png));
  await waitSettled(page, 1);
  return png;
}

test("exposure and a quarter turn change the converted picture: swapped size, brighter", async ({ page }) => {
  await gotoApp(page);
  await modeTab(page, "Edit").click(); // pictures dropped in the Edit area are saved in their own format (PNG here)
  const original = await addPicture(page);
  const before = await look(page, original);
  await openEditor(page);
  await slider(page, "Exposure").fill("1");
  await dialog(page).getByRole("button", { name: "Rotate right" }).click();
  await dialog(page).getByRole("button", { name: "Done" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(rows(page).nth(0).getByText("Edited")).toBeVisible();
  await expect(rows(page).nth(0)).toHaveAttribute("data-status", "done", { timeout: 30_000 });
  const out = await downloadRow(page, 0);
  const after = await look(page, out.bytes);
  expect([after.w, after.h]).toEqual([H, W]);
  expect(after.mean).toBeGreaterThan(before.mean + 15);
});

test("the edit comes back when the same picture is added again after a reload, and Clear saved edits forgets it", async ({ page }) => {
  await gotoApp(page);
  await modeTab(page, "Edit").click(); // pictures dropped in the Edit area are saved in their own format (PNG here)
  const png = await addPicture(page);
  await openEditor(page);
  await dialog(page).getByRole("button", { name: "Rotate left" }).click();
  await dialog(page).getByRole("button", { name: "Done" }).click();
  await expect(rows(page).nth(0).getByText("Edited")).toBeVisible();

  await page.reload();
  await modeTab(page, "Edit").click(); // pictures dropped in the Edit area are saved in their own format (PNG here)
  await uploadFiles(page, pngFile("again.png", png));
  await expect(rows(page).nth(0).getByText("Edited")).toBeVisible({ timeout: 20_000 });
  await expect(rows(page).nth(0)).toHaveAttribute("data-status", "done", { timeout: 30_000 });
  const out = await look(page, (await downloadRow(page, 0)).bytes);
  expect([out.w, out.h]).toEqual([H, W]);

  await page.getByRole("button", { name: "Clear saved edits" }).click();
  await expect(page.getByText("Saved edits were removed from this device. Pictures already in the list keep their edits.")).toBeVisible();
  await page.reload();
  await modeTab(page, "Edit").click(); // pictures dropped in the Edit area are saved in their own format (PNG here)
  await uploadFiles(page, pngFile("third.png", png));
  await waitSettled(page, 1);
  await expect(rows(page).nth(0).getByText("Edited")).toHaveCount(0);
});

test("Escape closes the editor without saving anything", async ({ page }) => {
  await gotoApp(page);
  await modeTab(page, "Edit").click(); // pictures dropped in the Edit area are saved in their own format (PNG here)
  await addPicture(page);
  await openEditor(page);
  await slider(page, "Exposure").fill("2");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(menu(page)).toBeFocused();
  await expect(rows(page).nth(0).getByText("Edited")).toHaveCount(0);
  await openEditor(page);
  await expect(slider(page, "Exposure")).toHaveValue("0");
});

test("every control can be used from the keyboard", async ({ page }) => {
  await gotoApp(page);
  await modeTab(page, "Edit").click(); // pictures dropped in the Edit area are saved in their own format (PNG here)
  await addPicture(page);
  await openEditor(page);
  for (const name of ["Crop from the left", "Crop from the top", "Crop from the right", "Crop from the bottom", "Exposure", "Contrast", "Saturation", "Temperature"]) {
    const s = slider(page, name);
    await s.focus();
    const before = await s.inputValue();
    await page.keyboard.press("ArrowRight");
    expect(await s.inputValue(), name).not.toBe(before);
  }
  const point = dialog(page).getByRole("slider", { name: "Curve point 3 of 5" });
  await point.focus();
  await page.keyboard.press("ArrowUp");
  await expect(point).toHaveAttribute("aria-valuenow", "52");
  await page.keyboard.press("Delete");
  await expect(point).toHaveAttribute("aria-valuenow", "50");
  for (const b of ["Rotate left", "Rotate right", "Flip horizontally", "Flip vertically", "Reset all", "Compare with original", "Done"]) {
    await dialog(page).getByRole("button", { name: b }).focus();
    await expect(dialog(page).getByRole("button", { name: b })).toBeFocused();
  }
  await slider(page, "Exposure").dblclick();
  await expect(slider(page, "Exposure")).toHaveValue("0");
});

test("compare shows the original next to the edit and goes back", async ({ page }) => {
  await gotoApp(page);
  await modeTab(page, "Edit").click(); // pictures dropped in the Edit area are saved in their own format (PNG here)
  await addPicture(page);
  await openEditor(page);
  await slider(page, "Exposure").fill("1.5");
  await dialog(page).getByRole("button", { name: "Compare with original" }).click();
  await expect(dialog(page).getByRole("slider", { name: "Comparison position" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Back to editing" }).click();
  await expect(dialog(page).getByRole("slider", { name: "Comparison position" })).toHaveCount(0);
});

test("a browser that cannot save edits says so once and still edits for the session", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true });
  });
  await gotoApp(page);
  await expect(page.getByText("This browser cannot save edits")).toBeVisible({ timeout: 20_000 });
  await modeTab(page, "Edit").click(); // pictures dropped in the Edit area are saved in their own format (PNG here)
  await addPicture(page);
  await openEditor(page);
  await dialog(page).getByRole("button", { name: "Flip horizontally" }).click();
  await dialog(page).getByRole("button", { name: "Done" }).click();
  await expect(rows(page).nth(0).getByText("Edited")).toBeVisible();
  await expect(rows(page).nth(0)).toHaveAttribute("data-status", "done", { timeout: 30_000 });
});

test("formats the browser cannot show have no editor", async ({ page }) => {
  await gotoApp(page);
  await modeTab(page, "Edit").click();
  await uploadFiles(page, { name: "x.tga", mimeType: "image/x-tga", buffer: Buffer.alloc(32) });
  await expect(rows(page).first()).toBeVisible();
  await expect(menu(page)).toBeDisabled();
});

test("undo and redo step back and forward through the edits, by button and by keyboard", async ({ page }) => {
  await gotoApp(page);
  await modeTab(page, "Edit").click(); // pictures dropped in the Edit area are saved in their own format (PNG here)
  await addPicture(page);
  await openEditor(page);
  const undo = dialog(page).getByRole("button", { name: "Undo" });
  const redo = dialog(page).getByRole("button", { name: "Redo" });
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();

  await slider(page, "Exposure").fill("1");
  await dialog(page).getByRole("button", { name: "Rotate right" }).click();
  await slider(page, "Contrast").fill("0.5");
  await expect(undo).toBeEnabled();

  await undo.click(); // contrast
  await expect(slider(page, "Contrast")).toHaveValue("0");
  await expect(slider(page, "Exposure")).toHaveValue("1");
  await undo.click(); // the quarter turn
  await undo.click(); // exposure
  await expect(slider(page, "Exposure")).toHaveValue("0");
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();

  await redo.click();
  await expect(slider(page, "Exposure")).toHaveValue("1");
  await slider(page, "Exposure").focus();
  await page.keyboard.press("Control+Shift+Z"); // redo: the quarter turn
  await page.keyboard.press("Control+y"); // redo: contrast
  await expect(slider(page, "Contrast")).toHaveValue("0.5");
  await expect(redo).toBeDisabled();
  await page.keyboard.press("Control+z");
  await expect(slider(page, "Contrast")).toHaveValue("0");

  // a change after undoing drops the redo steps; Reset all is itself one undoable step
  await slider(page, "Saturation").fill("0.4");
  await expect(redo).toBeDisabled();
  await dialog(page).getByRole("button", { name: "Reset all" }).click();
  await expect(slider(page, "Saturation")).toHaveValue("0");
  await undo.click();
  await expect(slider(page, "Saturation")).toHaveValue("0.4");
  await expect(slider(page, "Exposure")).toHaveValue("1");
});

test("a drag of one slider is a single undo step", async ({ page }) => {
  await gotoApp(page);
  await modeTab(page, "Edit").click(); // pictures dropped in the Edit area are saved in their own format (PNG here)
  await addPicture(page);
  await openEditor(page);
  const s = slider(page, "Exposure");
  await s.focus();
  for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowRight");
  await expect(s).toHaveValue("0.4");
  await dialog(page).getByRole("button", { name: "Undo" }).click();
  await expect(s).toHaveValue("0");
  await expect(dialog(page).getByRole("button", { name: "Undo" })).toBeDisabled();
});
