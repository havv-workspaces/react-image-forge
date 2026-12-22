import { expect, test, type Page } from "@playwright/test";
import { fakeCapture } from "./capture-helpers";

// Saved projects, against the real IndexedDB and OPFS of the browser (the GPU worker is the scripted one).
test.skip(process.env.VITE_CAPTURE !== "1", "3D Capture is hidden unless the build is made with VITE_CAPTURE=1");
test.skip(({ browserName }) => browserName !== "chromium", "OPFS writes and WebGL export are checked in Chromium");
test.use({ serviceWorkers: "block" });
test.setTimeout(120_000);

const make = (page: Page) => page.getByRole("button", { name: "Make 3D" });
const list = (page: Page) => page.locator(".capture__project");
const savedFolders = (page: Page) =>
  page.evaluate(async () => {
    try {
      const root = await navigator.storage.getDirectory();
      const dir = await (await root.getDirectoryHandle("object-capture")).getDirectoryHandle("projects");
      let n = 0;
      for await (const _ of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) n++;
      return n;
    } catch {
      return 0;
    }
  });
async function reopenTab(page: Page) {
  await page.reload();
  await page.getByRole("tab", { name: "3D Capture" }).click();
}
async function buildOne(page: Page) {
  await fakeCapture(page, "ok");
  await make(page).click();
  await expect(page.locator(".capture__make")).toHaveAttribute("data-status", "done");
}

test("a finished model is saved by itself, survives a reload, and opens again", async ({ page }) => {
  await buildOne(page);
  await expect(page.getByText("Saved to your projects.")).toBeVisible();
  await expect(list(page)).toHaveCount(1);
  await expect(list(page).first()).toContainText("thing");
  expect(await savedFolders(page)).toBe(1);

  await reopenTab(page);
  await expect(list(page)).toHaveCount(1);
  await list(page).first().getByRole("button", { name: /^Open/ }).click();
  await expect(page.locator(".capture__opened .capture__viewer canvas")).toBeVisible();
  await expect(page.locator(".capture__opened img")).toBeVisible(); // the photo it was built from
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator(".capture__opened").getByRole("button", { name: /Save this view/ }).click()]);
  expect(dl.suggestedFilename()).toBe("thing.png");
});

test("a saved project can be downloaded again as a .glb", async ({ page }) => {
  await buildOne(page);
  await expect(list(page)).toHaveCount(1);
  await reopenTab(page);
  await list(page).first().getByRole("button", { name: /^Open/ }).click();
  const opened = page.locator(".capture__opened");
  await expect(opened.locator(".capture__viewer canvas")).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), opened.getByRole("button", { name: "Download .glb" }).click()]);
  expect(dl.suggestedFilename()).toBe("thing.glb");
  const path = await dl.path();
  const bytes = (await import("node:fs")).readFileSync(path);
  expect(bytes.subarray(0, 4).toString("latin1")).toBe("glTF");
});

test("a saved project can be downloaded as a .ply mesh", async ({ page }) => {
  await buildOne(page);
  await expect(list(page)).toHaveCount(1);
  await reopenTab(page);
  await list(page).first().getByRole("button", { name: /^Open/ }).click();
  const opened = page.locator(".capture__opened");
  await expect(opened.locator(".capture__viewer canvas")).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), opened.getByRole("button", { name: "Download .ply" }).click()]);
  expect(dl.suggestedFilename()).toBe("thing.ply");
  const bytes = (await import("node:fs")).readFileSync((await dl.path())!);
  const head = bytes.subarray(0, 120).toString("latin1");
  expect(head.startsWith("ply\nformat binary_little_endian 1.0\nelement vertex ")).toBe(true);
  expect(Number(/element vertex (\d+)/.exec(head)?.[1])).toBeGreaterThan(0);
});

test("a saved project can be downloaded as a .usdz for Quick Look", async ({ page }) => {
  await buildOne(page);
  await expect(list(page)).toHaveCount(1);
  await reopenTab(page);
  await list(page).first().getByRole("button", { name: /^Open/ }).click();
  const opened = page.locator(".capture__opened");
  await expect(opened.locator(".capture__viewer canvas")).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), opened.getByRole("button", { name: "Download .usdz" }).click()]);
  expect(dl.suggestedFilename()).toBe("thing.usdz");
  if (process.env.OC_SAVE_USDZ) await dl.saveAs(process.env.OC_SAVE_USDZ); // by hand: a copy to check with USD tools or open on a phone
  const bytes = (await import("node:fs")).readFileSync((await dl.path())!);
  expect(bytes.subarray(0, 4).toString("latin1")).toBe("PK\x03\x04");
  expect(bytes.subarray(30, 40).toString("latin1")).toBe("model.usda");
});

test("the light and background chosen are remembered with the project", async ({ page }) => {
  await buildOne(page);
  await expect(list(page)).toHaveCount(1);
  await page.locator(".capture__make").getByLabel("Background").selectOption("transparent");
  await page.locator(".capture__make").getByLabel("Light").selectOption("outdoor");
  await page.waitForTimeout(1000); // the look is saved a moment after the last change

  await reopenTab(page);
  await list(page).first().getByRole("button", { name: /^Open/ }).click();
  const opened = page.locator(".capture__opened");
  await expect(opened.getByLabel("Background")).toHaveValue("transparent");
  await expect(opened.getByLabel("Light")).toHaveValue("outdoor");
});

test("deleting asks first, then removes the record and the files, and stays gone after a reload", async ({ page }) => {
  await buildOne(page);
  await expect(list(page)).toHaveCount(1);
  await list(page).first().getByRole("button", { name: /^Delete/ }).click();
  await list(page).first().getByRole("button", { name: "Keep" }).click();
  await expect(list(page)).toHaveCount(1); // kept
  await list(page).first().getByRole("button", { name: /^Delete/ }).click();
  await list(page).first().getByRole("button", { name: "Delete for good" }).click();
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByText(/Nothing saved yet/)).toBeVisible();
  await expect.poll(() => savedFolders(page)).toBe(0);
  await reopenTab(page);
  await expect(page.getByText(/Nothing saved yet/)).toBeVisible();
});

test("when the browser has almost no room the model is still shown, and the page says it was not saved", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.storage.estimate = async () => ({ quota: 1000, usage: 990 });
  });
  await buildOne(page);
  await expect(page.getByRole("alert").filter({ hasText: "Not saved" })).toBeVisible();
  await expect(page.locator(".capture__viewer canvas").first()).toBeVisible();
  await expect(list(page)).toHaveCount(0);
  expect(await savedFolders(page)).toBe(0);
});

test("where files cannot be saved the panel is absent and everything else still works", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.storage, "getDirectory", { configurable: true, value: undefined });
  });
  await buildOne(page);
  await expect(page.getByRole("heading", { name: "Saved projects" })).toHaveCount(0);
  await expect(page.getByText("Saved to your projects.")).toHaveCount(0);
  await expect(page.locator(".capture__viewer canvas")).toBeVisible();
});
