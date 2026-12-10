import { expect, test } from "@playwright/test";
import { unzipSync } from "fflate";
import { gotoApp, makeImage, MIME, pngFile, setTarget, uploadFiles, waitSettled } from "./fixtures";

type W = { showSaveFilePicker?: unknown; __saved?: { chunks: number[][]; closed: boolean; aborted: boolean } };

async function twoDone(page: import("@playwright/test").Page) {
  await setTarget(page, "webp");
  const png = await makeImage(page, MIME.png);
  await uploadFiles(page, [pngFile("one.png", png), pngFile("two.png", png)]);
  await waitSettled(page, 2);
}

test("where the save picker exists the ZIP is streamed to the chosen file", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as W;
    w.__saved = { chunks: [], closed: false, aborted: false };
    w.showSaveFilePicker = async () => {
      return {
        createWritable: async () => ({
          write: async (c: Uint8Array) => void w.__saved!.chunks.push([...c]),
          close: async () => void (w.__saved!.closed = true),
          abort: async () => void (w.__saved!.aborted = true),
        }),
      };
    };
  });
  await gotoApp(page);
  await twoDone(page);
  await page.getByRole("button", { name: "Download all (.zip)" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__saved!.closed)).toBe(true);
  const chunks = await page.evaluate(() => (window as unknown as W).__saved!.chunks);
  const all = Uint8Array.from(chunks.flat());
  expect(Object.keys(unzipSync(all)).sort()).toEqual(["one.webp", "two.webp"]);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download all (.zip)" })).toBeEnabled();
});

test("closing the save dialog is a quiet cancel, not an error", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as W).showSaveFilePicker = async () => {
      throw new DOMException("The user aborted a request.", "AbortError");
    };
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await gotoApp(page);
  await twoDone(page);
  await page.getByRole("button", { name: "Download all (.zip)" }).click();
  await expect(page.getByRole("button", { name: "Download all (.zip)" })).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a write failure aborts the partial file and shows the ZIP error", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as W;
    w.__saved = { chunks: [], closed: false, aborted: false };
    w.showSaveFilePicker = async () => ({
      createWritable: async () => ({
        write: async () => {
          throw new Error("disk full");
        },
        close: async () => void (w.__saved!.closed = true),
        abort: async () => void (w.__saved!.aborted = true),
      }),
    });
  });
  await gotoApp(page);
  await twoDone(page);
  await page.getByRole("button", { name: "Download all (.zip)" }).click();
  await expect(page.getByRole("alert")).toContainText("Could not build the ZIP");
  const s = await page.evaluate(() => (window as unknown as W).__saved!);
  expect(s.aborted).toBe(true);
  expect(s.closed).toBe(false);
});
