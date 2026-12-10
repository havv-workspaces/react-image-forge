import { expect, test } from "@playwright/test";
import { gotoApp, makeImage, MIME, pngFile, rows, setTarget, uploadFiles, waitSettled } from "./fixtures";

const menuButton = (page: import("@playwright/test").Page) => rows(page).nth(0).getByRole("button", { name: /^More actions for/ });

test("compare opens a before/after slider, moves 5 % per arrow key and returns focus on Escape", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "jpeg");
  await uploadFiles(page, pngFile("pic.png", await makeImage(page, MIME.png, 320, 240)));
  await waitSettled(page, 1);
  await menuButton(page).click();
  await page.getByRole("menuitem", { name: "Compare before and after" }).click();
  const sheet = page.getByRole("dialog", { name: "Before and after" });
  await expect(sheet).toBeVisible();
  const slider = sheet.getByRole("slider", { name: "Comparison position" });
  await expect(slider).toHaveValue("50");
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("55");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(slider).toHaveValue("45");
  await page.keyboard.press("Home");
  await expect(slider).toHaveValue("0");
  await page.keyboard.press("End");
  await expect(slider).toHaveValue("100");
  // both pictures really decoded in the page
  const sizes = await sheet.locator("img").evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).naturalWidth));
  expect(sizes).toEqual([320, 320]);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
});

test("compare is offered only when the output can be shown by the browser", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "tiff");
  await uploadFiles(page, pngFile("pic.png", await makeImage(page, MIME.png, 64, 64)));
  await waitSettled(page, 1);
  await menuButton(page).click();
  await expect(page.getByRole("menuitem", { name: "Compare before and after" })).toBeDisabled();
});

test("the object URLs of the sheet are revoked when it closes", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "jpeg");
  await uploadFiles(page, pngFile("pic.png", await makeImage(page, MIME.png, 64, 64)));
  await waitSettled(page, 1);
  await menuButton(page).click();
  await page.getByRole("menuitem", { name: "Compare before and after" }).click();
  const sheet = page.getByRole("dialog", { name: "Before and after" });
  const urls = await sheet.locator("img").evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).src));
  expect(urls.every((u) => u.startsWith("blob:"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  for (const u of urls) {
    // an <img> load (img-src allows blob:) rather than fetch(), which the page's CSP connect-src would block either way
    const alive = await page.evaluate((u) => new Promise<boolean>((r) => { const i = new Image(); i.onload = () => r(true); i.onerror = () => r(false); i.src = u; }), u);
    expect(alive, "the URL must no longer resolve").toBe(false);
  }
});
