import { expect, test } from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TOLERANCE = 2; // per channel, 8-bit (the wave's parity limit)

let server: ViteDevServer;
let origin = "";

test.beforeAll(async () => {
  // the real sources through a throwaway dev server on a random port (never 5173)
  server = await createServer({ root, configFile: path.join(root, "vite.config.ts"), logLevel: "silent", server: { host: "127.0.0.1", port: 0, strictPort: false, hmr: false } });
  await server.listen();
  origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
});
test.afterAll(async () => {
  await server?.close();
});

const RECIPES: Record<string, object> = {
  identity: { v: 1 },
  exposure: { v: 1, exposure: 1 },
  "contrast and saturation": { v: 1, contrast: 0.5, saturation: -0.3 },
  "temperature and curve": { v: 1, temperature: 0.6, curve: [[0, 0], [0.25, 0.5], [0.7, 0.65], [1, 1]] },
  "crop, rotate, flip": { v: 1, crop: { x: 20, y: 10, w: 150, h: 100 }, rotate: 90, flipH: true },
  "rotate 270 and flipV": { v: 1, rotate: 270, flipV: true, exposure: -0.5 },
  "everything": { v: 1, crop: { x: 5, y: 5, w: 200, h: 120 }, rotate: 180, flipH: true, exposure: 0.7, contrast: -0.4, saturation: 0.5, temperature: -0.3, curve: [[0, 0.05], [0.5, 0.6], [1, 0.95]] },
};

async function open(page: import("@playwright/test").Page, forceCpu: boolean) {
  await page.goto(`${origin}/e2e/fixtures/parity.html`);
  await page.waitForFunction(() => (window as unknown as { ready?: Promise<boolean> }).ready !== undefined);
  return page.evaluate((f) => (window as unknown as { open(f: boolean): Promise<string> }).open(f), forceCpu);
}
const compare = (page: import("@playwright/test").Page, recipe: object) =>
  page.evaluate((r) => (window as unknown as { compare(r: object): Promise<{ mode: string; max: number; got: number[]; ref: number[] }> }).compare(r), recipe);

test.describe("GPU preview against the Rust reference", () => {
  for (const [name, recipe] of Object.entries(RECIPES)) {
    test(`${name}: at most ${TOLERANCE}/255 per channel`, async ({ page }) => {
      const mode = await open(page, false);
      test.skip(mode !== "gpu", "no WebGPU in this browser");
      const r = await compare(page, recipe);
      expect(r.mode).toBe("gpu");
      expect(r.got).toEqual(r.ref);
      expect(r.max).toBeLessThanOrEqual(TOLERANCE);
    });
  }

  test("losing the GPU switches the preview to the CPU, on a new canvas, and it keeps working", async ({ page }) => {
    const mode = await open(page, false);
    test.skip(mode !== "gpu", "no WebGPU in this browser");
    await compare(page, RECIPES.exposure!);
    const lost = await page.evaluate(() => (window as unknown as { loseGpu(): Promise<{ mode: string; modes: string[]; canvasConnected: boolean }> }).loseGpu());
    expect(lost.mode).toBe("cpu");
    expect(lost.modes).toEqual(["cpu"]);
    expect(lost.canvasConnected).toBe(true);
    const r = await compare(page, RECIPES.everything!);
    expect(r.mode).toBe("cpu");
    expect(r.max).toBe(0);
  });
});

test("opening another picture in the same host is not undone by the old preview being disposed", async ({ page }) => {
  const first = await open(page, false);
  test.skip(first !== "gpu", "no WebGPU in this browser");
  const second = await page.evaluate(() => (window as unknown as { open(f: boolean): Promise<string> }).open(false));
  test.skip(second !== "gpu", "no WebGPU in this browser");
  await page.waitForTimeout(500); // the old device's `lost` promise resolves in here
  const state = await page.evaluate(() => (window as unknown as { hostState(): { children: number; connected: boolean; mode: string } }).hostState());
  expect(state).toEqual({ children: 1, connected: true, mode: "gpu" });
  const r = await compare(page, RECIPES.exposure!);
  expect(r.mode).toBe("gpu");
  expect(r.max).toBeLessThanOrEqual(TOLERANCE);
});

test.describe("CPU preview (always runs)", () => {
  for (const [name, recipe] of Object.entries(RECIPES)) {
    test(`${name}: identical to the reference`, async ({ page }) => {
      expect(await open(page, true)).toBe("cpu");
      const r = await compare(page, recipe);
      expect(r.mode).toBe("cpu");
      expect(r.max).toBe(0);
      expect(r.got).toEqual(r.ref);
    });
  }
});
