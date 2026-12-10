import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { exifTiff, gotoApp, makeImage, MIME, pngFile, rows, uploadFiles, waitSettled, withExif, type UploadFile } from "./fixtures";

const TIFF = exifTiff({ make: "Canon", model: "EOS R5", orientation: 6, lat: [21, 1, 30], lon: [105, 50, 0] });

async function gpsJpeg(page: Page, name = "photo.jpg"): Promise<UploadFile> {
  return { name, mimeType: MIME.jpeg, buffer: withExif(await makeImage(page, MIME.jpeg), TIFF) };
}

const menuButton = (page: Page, i = 0) => rows(page).nth(i).getByRole("button", { name: /^More actions for/ });

test("the inspector shows GPS, camera and orientation of a photo, and closes with Escape", async ({ page }) => {
  await gotoApp(page);
  await uploadFiles(page, await gpsJpeg(page));
  await waitSettled(page, 1);
  await menuButton(page).click();
  await page.getByRole("menuitem", { name: "Inspect file" }).click();
  const sheet = page.getByRole("dialog", { name: "File details" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("This file contains GPS coordinates.")).toBeVisible();
  await expect(sheet.getByText("21.02500, 105.83333")).toBeVisible();
  await expect(sheet.getByText("Canon EOS R5")).toBeVisible();
  await expect(sheet.getByText("90° clockwise")).toBeVisible();
  await expect(sheet.getByText("None found.")).toBeVisible(); // no Content Credentials
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
});

test("a file without personal metadata says so", async ({ page }) => {
  await gotoApp(page);
  await uploadFiles(page, { name: "plain.jpg", mimeType: MIME.jpeg, buffer: await makeImage(page, MIME.jpeg) });
  await waitSettled(page, 1);
  await menuButton(page).click();
  await page.getByRole("menuitem", { name: "Inspect file" }).click();
  await expect(page.getByText("No personal metadata found.")).toBeVisible();
});

test("downloading without metadata removes GPS and camera but keeps the image and its orientation", async ({ page }) => {
  await gotoApp(page);
  await uploadFiles(page, await gpsJpeg(page, "holiday.jpg"));
  await waitSettled(page, 1);
  await menuButton(page).click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Download without metadata" }).click()]);
  expect(dl.suggestedFilename()).toBe("holiday.clean.jpg");
  const path = await dl.path();
  const bytes = (await import("node:fs")).readFileSync(path);
  expect(bytes.subarray(0, 2).toString("hex")).toBe("ffd8");
  expect(bytes.includes(Buffer.from("Canon"))).toBe(false);
  expect(bytes.includes(Buffer.from("EOS R5"))).toBe(false);
  // a one-tag EXIF block is left so the picture keeps its orientation, and nothing else personal
  const exif = bytes.indexOf(Buffer.from("Exif"));
  expect(exif).toBeGreaterThan(0);
  expect(bytes.readUInt16BE(exif - 2)).toBeLessThan(40);
});

test("the row menu offers no inspection for formats without metadata support", async ({ page }) => {
  await gotoApp(page);
  await uploadFiles(page, { name: "a.gif", mimeType: MIME.gif, buffer: Buffer.from("R0lGODlhAQABAAAAACw=", "base64") });
  await expect(rows(page).first()).toBeVisible();
  await menuButton(page).click();
  await expect(page.getByRole("menuitem", { name: "Inspect file" })).toBeDisabled();
});

test("two copies of the same picture are flagged as possible duplicates", async ({ page }) => {
  await gotoApp(page);
  const png = await makeImage(page, MIME.png, 200, 150);
  const other = await makeImage(page, MIME.png, 64, 64);
  await uploadFiles(page, [pngFile("first.png", png), pngFile("second.png", png), pngFile("other.png", other)]);
  await waitSettled(page, 3);
  await expect(rows(page).nth(1).getByText("Possible duplicate of first.png")).toBeVisible({ timeout: 20_000 });
  await expect(rows(page).nth(0).getByText(/Possible duplicate/)).toHaveCount(0);
});

/** A real signed image: the sample shipped inside the c2pa crate (found in the cargo registry; nothing is committed). */
function c2paSample(): Buffer | null {
  const registry = path.join(process.env.CARGO_HOME ?? path.join(os.homedir(), ".cargo"), "registry", "src");
  if (!fs.existsSync(registry)) return null;
  for (const host of fs.readdirSync(registry)) {
    const dir = path.join(registry, host);
    for (const krate of fs.readdirSync(dir)) {
      if (!krate.startsWith("c2pa-0.92.5")) continue;
      const file = path.join(dir, krate, "src", "identity", "tests", "fixtures", "claim_aggregation", "ica_validation", "success.jpg");
      if (fs.existsSync(file)) return fs.readFileSync(file);
    }
  }
  return null;
}

test("Content Credentials: a signed image verifies, a changed one is reported as invalid", async ({ page }) => {
  const sample = c2paSample();
  test.skip(!sample, "the c2pa sample image is not in the cargo registry on this machine");
  await gotoApp(page);
  await uploadFiles(page, { name: "signed.jpg", mimeType: MIME.jpeg, buffer: sample! });
  await menuButton(page).click();
  await page.getByRole("menuitem", { name: "Inspect file" }).click();
  const sheet = page.getByRole("dialog", { name: "File details" });
  await expect(sheet.getByText(/^Valid: the signature and checksums verify/)).toBeVisible({ timeout: 30_000 });
  await expect(sheet.getByText(/not checked against a trust list/)).toBeVisible();
  await page.keyboard.press("Escape");

  const tampered = Buffer.from(sample!);
  tampered[Math.floor(tampered.length * 0.9)] ^= 0xff;
  await uploadFiles(page, { name: "changed.jpg", mimeType: MIME.jpeg, buffer: tampered });
  await menuButton(page, 1).click();
  await page.getByRole("menuitem", { name: "Inspect file" }).click();
  await expect(page.getByRole("dialog", { name: "File details" }).getByText(/^Invalid: the credentials fail their checks/)).toBeVisible({ timeout: 30_000 });
});
