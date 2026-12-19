import { expect, test, type Page } from "@playwright/test";
import { gotoApp, type UploadFile } from "./fixtures";

// 3D Capture is behind a build flag: the production build hides its tab. Run this file with
//   VITE_CAPTURE=1 pnpm build && VITE_CAPTURE=1 pnpm exec playwright test capture
test.skip(process.env.VITE_CAPTURE !== "1", "3D Capture is hidden unless the build is made with VITE_CAPTURE=1");

type Kind = "sharp" | "blurry" | "tiny";

/** A JPEG made in the page: fine random texture (sharp), the same blurred on purpose, or a small one. */
async function photo(page: Page, name: string, kind: Kind): Promise<UploadFile> {
  const b64 = await page.evaluate(
    async ([kind]) => {
      const [w, h] = kind === "tiny" ? [200, 150] : [1200, 900];
      const sharp = document.createElement("canvas");
      sharp.width = w;
      sharp.height = h;
      const g = sharp.getContext("2d")!;
      g.fillStyle = "#808080";
      g.fillRect(0, 0, w, h);
      let seed = 4242;
      // Fine texture all over, like the grain of a real photo, so it is still detailed after being shrunk to 512 px.
      for (let i = 0; i < 9000; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        g.fillStyle = `hsl(${seed % 360} 60% ${15 + (seed >> 9) % 70}%)`;
        g.fillRect(seed % w, (seed >> 8) % h, 3 + (seed >> 4) % 4, 3 + (seed >> 6) % 4);
      }
      let out = sharp;
      if (kind === "blurry") {
        out = document.createElement("canvas");
        out.width = w;
        out.height = h;
        const o = out.getContext("2d")!;
        o.filter = "blur(24px)";
        o.drawImage(sharp, 0, 0);
      }
      const blob: Blob = await new Promise((r) => out.toBlob((x) => r(x!), "image/jpeg", 0.95));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (const c of buf) s += String.fromCharCode(c);
      return btoa(s);
    },
    [kind] as const,
  );
  return { name, mimeType: "image/jpeg", buffer: Buffer.from(b64, "base64") };
}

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
  await page.locator('input[type="file"]:not([accept*=".glb"])').setInputFiles([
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
  const input = page.locator('input[type="file"]:not([accept*=".glb"])');
  await input.setInputFiles([await photo(page, "a.jpg", "sharp"), await photo(page, "b.jpg", "sharp"), await photo(page, "c.jpg", "sharp"), await photo(page, "d.jpg", "sharp")]);
  await settled(page);
  await input.setInputFiles([await photo(page, "e.jpg", "sharp")]);
  await expect(page.getByText("Only the first 4 photos were added.")).toBeVisible();
  await expect(items(page)).toHaveCount(4);
  await page.getByRole("button", { name: "Remove a.jpg" }).click();
  await expect(items(page)).toHaveCount(3);
});
