import { unzipSync } from "fflate";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./fixtures";

// A video of a walk around an object becomes the frames the HQ mode needs. The page is served with the site's real
// headers in CI (wrangler dev), so this also proves the CSP lets a blob: video play. Needs the capture build.
test.skip(process.env.VITE_CAPTURE !== "1", "3D Capture is hidden unless the build is made with VITE_CAPTURE=1");
test.skip(({ browserName }) => browserName !== "chromium", "decoding the test VP9 video is checked in Chromium");
test.setTimeout(120_000);

const SIX = "e2e/media/orbit-6s.webm"; // 6 s, 320x180, a test card that turns once round: every moment looks different
const TWO = "e2e/media/orbit-2s.webm"; // under the 3 s minimum
const THREE = "e2e/media/orbit-3s.webm"; // allowed, but short

async function openVideoPanel(page: Page) {
  await gotoApp(page);
  await page.getByRole("tab", { name: "3D Capture" }).click();
  await expect(page.getByRole("heading", { name: "Video of the object" })).toBeVisible();
}
const input = (page: Page) => page.locator('input[type="file"][accept="video/*"]');
const panel = (page: Page) => page.locator(".capture__video");

test("a video becomes its sharpest frames, shown and downloadable as a ZIP of JPEGs, under the site's CSP", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => /Content Security Policy|violat/i.test(m.text()) && violations.push(m.text()));
  await openVideoPanel(page);
  await input(page).setInputFiles(SIX);
  await expect(panel(page)).toHaveAttribute("data-status", "done", { timeout: 90_000 });

  const n = Number(await panel(page).getAttribute("data-frames"));
  expect(n).toBeGreaterThanOrEqual(20); // 6 s asks for 36 (6 a second); some may be dropped as repeats or blurry
  expect(n).toBeLessThanOrEqual(36);
  await expect(panel(page).getByRole("status")).toContainText(`${n} frames kept from a 6 s video`);
  await expect(panel(page).locator(".capture__frames img").first()).toBeVisible();
  await expect(panel(page).getByRole("note")).toContainText("This video is short (6 s)"); // under 15 s: allowed, with advice

  const [dl] = await Promise.all([page.waitForEvent("download"), panel(page).getByRole("button", { name: "Download frames (ZIP)" }).click()]);
  expect(dl.suggestedFilename()).toBe("orbit-6s-frames.zip");
  const files = unzipSync(new Uint8Array(await readFile((await dl.path())!)));
  const names = Object.keys(files);
  expect(names).toHaveLength(n);
  expect(names[0]).toBe("frame-001.jpg");
  expect(names.at(-1)).toBe(`frame-${String(n).padStart(3, "0")}.jpg`);
  for (const name of names) {
    const b = files[name]!;
    expect([b[0], b[1]]).toEqual([0xff, 0xd8]); // a JPEG
    expect(b.length).toBeGreaterThan(1000);
  }
  // the frames really differ from each other (not the same picture n times)
  expect(new Set(names.map((x) => Buffer.from(files[x]!).toString("base64"))).size).toBe(n);
  expect(violations).toEqual([]);
});

test("a video under 3 s is refused, a short one is accepted with advice, a non-video and cancelling get a plain message", async ({ page }) => {
  await openVideoPanel(page);
  await input(page).setInputFiles(TWO);
  await expect(panel(page).getByRole("alert")).toHaveText(/shorter than 3 seconds/);

  await input(page).setInputFiles(THREE); // accepted: told to film longer, and how many frames survived
  await expect(panel(page)).toHaveAttribute("data-status", "done", { timeout: 60_000 });
  await expect(panel(page).getByRole("note").first()).toContainText("This video is short (3 s)");

  await input(page).setInputFiles({ name: "notes.mp4", mimeType: "video/mp4", buffer: Buffer.from("this is text, not a video") });
  await expect(panel(page).getByRole("alert")).toHaveText(/cannot read this video/);

  await input(page).setInputFiles(SIX);
  await expect(panel(page)).toHaveAttribute("data-status", "running");
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(panel(page)).toHaveAttribute("data-status", "idle");
  await expect(input(page)).toBeAttached();
});
