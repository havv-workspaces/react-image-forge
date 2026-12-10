import { expect, test } from "@playwright/test";
import { gotoApp, makeImage, MIME, pngFile, rows, setTarget, uploadFiles, waitSettled } from "./fixtures";

// Plain DOM reads: Playwright's `locator.evaluateAll` on a dialog that is still animating in crashes Firefox's content process
// (reproduced with an empty page: it is the tooling, not the app), so the sheet's pictures are read with page.evaluate.
const pictures = (page: import("@playwright/test").Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>("dialog[open] img")].map((i) => ({ src: i.src, w: i.naturalWidth })));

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
  // both pictures really decoded in the page (checked first, before any key is pressed)
  expect((await pictures(page)).map((p) => p.w)).toEqual([320, 320]);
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
  // Browsers differ in whether a revoked blob URL can still be drawn from their image cache (Firefox can), so the
  // revocation itself is observed: every URL the sheet creates must be revoked once it is closed.
  await page.addInitScript(() => {
    const w = window as unknown as { __created: string[]; __revoked: string[] };
    w.__created = [];
    w.__revoked = [];
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (o: Blob | MediaSource) => {
      const u = create(o);
      w.__created.push(u);
      return u;
    };
    URL.revokeObjectURL = (u: string) => {
      w.__revoked.push(u);
      revoke(u);
    };
  });
  await gotoApp(page);
  await setTarget(page, "jpeg");
  await uploadFiles(page, pngFile("pic.png", await makeImage(page, MIME.png, 64, 64)));
  await waitSettled(page, 1);
  await menuButton(page).click();
  await page.getByRole("menuitem", { name: "Compare before and after" }).click();
  const sheet = page.getByRole("dialog", { name: "Before and after" });
  await expect(sheet).toBeVisible();
  const urls = (await pictures(page)).map((p) => p.src);
  expect(urls).toHaveLength(2);
  expect(urls.every((u) => u.startsWith("blob:"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  const revoked = await page.evaluate(() => (window as unknown as { __revoked: string[] }).__revoked);
  for (const u of urls) expect(revoked, `${u} must be revoked`).toContain(u);
});
