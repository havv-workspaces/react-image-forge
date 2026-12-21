import { unzipSync } from "fflate";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { writeSplatPly, type Splats } from "../src/capture/splat/ply";
import { gotoApp } from "./fixtures";

// The high-quality chain (video -> masks -> camera solve -> training -> splat) with SCRIPTED workers in place of the two
// GPU ones, so it runs on a CI runner with no GPU: it checks everything around them (progress, cancelling, the saved steps,
// resuming, the warnings, the viewer, the downloads), not the models. The real thing is e2e/capture-real.spec.ts (by hand).
// Needs the capture build, and the page served with the site's real headers: a worker script must say COEP/CORP too (D15).
test.skip(process.env.VITE_CAPTURE !== "1", "3D Capture is hidden unless the build is made with VITE_CAPTURE=1");
test.skip(({ browserName }) => browserName !== "chromium", "decoding the test VP9 video is checked in Chromium");
test.setTimeout(180_000);
// a route only sees the worker scripts when the page's own service worker is out of the way
test.use({ serviceWorkers: "block" });

const VIDEO = "e2e/media/orbit-6s.webm";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const HEADERS = { "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "same-origin" };

/** 600 red splats in a ball: enough for the viewer to have something to draw. */
function ball(): Uint8Array {
  const n = 600;
  const s: Splats = { count: n, position: new Float32Array(n * 3), scale: new Float32Array(n * 3).fill(Math.log(0.08)), rotation: new Float32Array(n * 4), opacity: new Float32Array(n).fill(4), dc: new Float32Array(n * 3), restCount: 0, rest: new Float32Array(0) };
  let seed = 5;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < n; i++) {
    s.rotation.set([1, 0, 0, 0], i * 4);
    s.dc.set([1, -1, -1], i * 3);
    let x, y, z;
    do { x = rnd() * 2 - 1; y = rnd() * 2 - 1; z = rnd() * 2 - 1; } while (x * x + y * y + z * z > 1);
    s.position.set([x, y, z], i * 3);
  }
  return writeSplatPly(s);
}

/** What the scripted camera solve / training do: `ok`, `fail` (training fails), `hang` (training never answers), `few` (only 3 frames find a camera). */
type TrainMode = "ok" | "fail" | "hang" | "few";
const trainSource = (mode: TrainMode, ply: Uint8Array) => `
const PLY = Uint8Array.from(atob(${JSON.stringify(Buffer.from(ply).toString("base64"))}), (c) => c.charCodeAt(0));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
self.onmessage = async (e) => {
  const { id, op } = e.data;
  const say = (m) => self.postMessage({ id, ...m });
  if (op === "open") return say({ type: "done", value: { op } });
  if (op === "load") { n = e.data.frames.length; say({ type: "progress", stage: "decode", fraction: 0.5 }); await sleep(30); return say({ type: "done", value: { op } }); }
  if (op === "solve") {
    say({ type: "progress", stage: "solve", fraction: 0.4 }); await sleep(60);
    const registered = ${JSON.stringify(mode)} === "few" ? 3 : n;
    return say({ type: "done", value: { op, recon: Uint8Array.of(1, 2, 3), registered, total: n, coverage: { arcDeg: 200, elevationSpreadDeg: 5, verdict: "partial" } } });
  }
  if (op === "useRecon") return say({ type: "done", value: { op } });
  if (op === "train") {
    if (${JSON.stringify(mode)} === "hang") { say({ type: "progress", stage: "train", fraction: 0.1, iter: 100, splats: 1000 }); return; }
    for (let i = 1; i <= 4; i++) { say({ type: "progress", stage: "train", fraction: i / 4, iter: i * 2000, splats: i * 1000 }); await sleep(40); }
    if (${JSON.stringify(mode)} === "fail") return say({ type: "error", code: "ai_failed" });
    return say({ type: "done", value: { op, ply: PLY, summary: { splats: 600, iterations: 8000 } } });
  }
};
`;

/** Frames 0 and 1 are the bad ones: nothing found, and the object cut off by the frame's edge. */
const masksSource = () => `
const PNG = Uint8Array.from(atob(${JSON.stringify(PNG)}), (c) => c.charCodeAt(0));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
self.onmessage = async (e) => {
  const { id, frames } = e.data;
  const say = (m) => self.postMessage({ id, ...m });
  say({ type: "progress", stage: "waiting", fraction: 0 });
  await sleep(30);
  say({ type: "progress", stage: "download", fraction: 1, cached: true });
  for (let i = 0; i < frames.length; i++) {
    const stats = i === 0 ? { coverage: 0, edge: 0 } : i === 1 ? { coverage: 0.4, edge: 0.9 } : { coverage: 0.2, edge: 0 };
    say({ type: "mask", index: i, stats, ...(i > 1 ? { mask: new Blob([PNG], { type: "image/png" }) } : {}) });
    say({ type: "progress", stage: "masks", fraction: (i + 1) / frames.length });
    await sleep(3);
  }
  say({ type: "done", ms: 1234 });
};
`;

/** Both workers replaced by scripts; `mode.train` can be changed between page loads. `gpu`: a stub WebGPU with ample limits (a CI runner has none), or none at all. */
async function scripted(page: Page, mode: { train: TrainMode }, gpu: "stub" | "weak" | "none" = "stub") {
  if (gpu === "stub" || gpu === "weak") {
    await page.addInitScript((weak) => {
      Object.defineProperty(navigator, "gpu", { configurable: true, value: { requestAdapter: async () => ({ info: { vendor: "test", architecture: weak ? "weak" : "stub" }, limits: weak ? { maxBufferSize: 64 * 2 ** 20, maxStorageBufferBindingSize: 16 * 2 ** 20 } : { maxBufferSize: 2 ** 32, maxStorageBufferBindingSize: 2 ** 30 } }) } });
    }, gpu === "weak");
  } else {
    await page.addInitScript(() => Object.defineProperty(navigator, "gpu", { configurable: true, value: undefined }));
  }
  const ply = ball();
  await page.route("**/assets/masks.worker-*.js", (route) => route.fulfill({ contentType: "text/javascript", body: masksSource(), headers: HEADERS }));
  await page.route("**/assets/train.worker-*.js", (route) => route.fulfill({ contentType: "text/javascript", body: trainSource(mode.train, ply), headers: HEADERS }));
  await gotoApp(page);
  await page.getByRole("tab", { name: "3D Capture" }).click();
}

async function masked(page: Page) {
  await page.locator('input[type="file"][accept="video/*"]').setInputFiles(VIDEO);
  await expect(page.locator(".capture__video")).toHaveAttribute("data-status", "done", { timeout: 90_000 });
  await page.getByRole("button", { name: "Cut out the object in every frame" }).click();
  await expect(page.locator(".capture__masks")).toHaveAttribute("data-status", "done", { timeout: 30_000 });
}
const hq = (page: Page) => page.locator(".capture__hq");
const build = (page: Page) => page.getByRole("button", { name: "Build the high-quality 3D (splat)" });
const heldLocks = (page: Page) => page.evaluate(async () => ((await navigator.locks.query()).held ?? []).map((l) => l.name ?? ""));

test("frames get masks (bad ones left out), the build runs, warns about a partial circle, and shows and saves the splat", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await scripted(page, { train: "ok" });
  await masked(page);

  const frames = Number(await page.locator(".capture__video").getAttribute("data-frames"));
  const kept = Number(await page.locator(".capture__masks").getAttribute("data-kept"));
  expect(kept).toBe(frames - 2);
  await expect(page.locator(".capture__masks").getByRole("status")).toContainText(`${kept} frames have a mask (1 without an object, 0 with it too small, 1 cut off by the frame)`);

  // the ZIP holds the kept frames with their masks beside them, nothing for the two that were left out
  const [zip] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download frames and masks (ZIP)" }).click()]);
  expect(zip.suggestedFilename()).toBe("orbit-6s-masked.zip");
  const names = Object.keys(unzipSync(new Uint8Array(await readFile((await zip.path())!))));
  expect(names.filter((x) => x.startsWith("masks/"))).toHaveLength(kept);
  expect(names.filter((x) => /^frame-\d+\.jpg$/.test(x))).toHaveLength(kept);
  expect(names).not.toContain("frame-001.jpg");

  await build(page).click();
  await expect(hq(page)).toHaveAttribute("data-status", "done", { timeout: 60_000 });
  const stats = JSON.parse((await hq(page).getAttribute("data-stats")) ?? "null");
  expect(stats).toMatchObject({ frames: kept, registered: kept, splats: 600 });
  await expect(hq(page).locator("[data-coverage=partial]")).toContainText("only 200°"); // the scripted solve says so
  await expect(hq(page).locator("canvas")).toBeVisible({ timeout: 60_000 });
  // the clean-up works on the result in place; the saved checkpoint stays as trained
  await hq(page).getByRole("button", { name: /Clean up splat/ }).click();
  await expect(hq(page).getByRole("status").filter({ hasText: "Cleaned up:" })).toContainText(/Cleaned up: 600 to \d+ splats/);
  const [ply] = await Promise.all([page.waitForEvent("download"), hq(page).getByRole("button", { name: "Download the splat (.ply)" }).click()]);
  expect((await readFile((await ply.path())!)).subarray(0, 3).toString()).toBe("ply");

  // saved with all three steps: nothing is held any more
  await expect(page.locator(".capture__saved li").first()).toContainText("3 of 3 steps saved");
  expect((await heldLocks(page)).filter((n) => n.startsWith("oc-job:"))).toEqual([]);
  expect(errors).toEqual([]);
});

test("a build whose training fails keeps its frames and camera solve, and resumes after a reload without solving again", async ({ page }) => {
  const mode = { train: "fail" as TrainMode };
  await scripted(page, mode);
  await masked(page);
  await build(page).click();
  await expect(hq(page)).toHaveAttribute("data-status", "failed", { timeout: 60_000 });
  await expect(hq(page).getByRole("alert")).toContainText("Something went wrong");
  const row = page.locator(".capture__saved li").first();
  await expect(row).toContainText("2 of 3 steps saved");
  expect(await row.getAttribute("data-state")).toBe("failed");

  mode.train = "ok";
  await page.reload();
  await page.getByRole("tab", { name: "3D Capture" }).click();
  const again = page.locator(".capture__saved li").first();
  await expect(again).toContainText("2 of 3 steps saved");
  await again.getByRole("button", { name: "Resume" }).click();
  await expect(hq(page)).toHaveAttribute("data-status", "done", { timeout: 60_000 });
  const stats = JSON.parse((await hq(page).getAttribute("data-stats")) ?? "null");
  expect(stats.seconds.solve, "the camera solve was not run again").toBeUndefined();
  expect(stats.seconds.train).toBeDefined();

  // a finished build reopens from its checkpoints after another reload, and can be deleted
  await page.reload();
  await page.getByRole("tab", { name: "3D Capture" }).click();
  const done = page.locator(".capture__saved li").first();
  await expect(done).toContainText("3 of 3 steps saved");
  await done.getByRole("button", { name: "Open" }).click();
  await expect(hq(page).locator("canvas")).toBeVisible({ timeout: 60_000 });
  await done.getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".capture__saved li")).toHaveCount(0);
});

test("too few frames that find a camera ends the build with a plain message, keeping the frames", async ({ page }) => {
  await scripted(page, { train: "few" });
  await masked(page);
  await build(page).click();
  await expect(hq(page)).toHaveAttribute("data-status", "failed", { timeout: 60_000 });
  await expect(hq(page).getByRole("alert")).toContainText("The cameras could not be found");
  await expect(page.locator(".capture__saved li").first()).toContainText("1 of 3 steps saved");
});

test("cancelling a build in the middle of training stops it, lets go of the job's lock, and keeps the saved steps", async ({ page }) => {
  await scripted(page, { train: "hang" });
  await masked(page);
  await build(page).click();
  await expect(hq(page)).toHaveAttribute("data-step", "train", { timeout: 60_000 });
  expect((await heldLocks(page)).some((n) => n.startsWith("oc-job:"))).toBe(true);
  await hq(page).getByRole("button", { name: "Cancel" }).click();
  await expect(hq(page)).toHaveAttribute("data-status", "idle");
  await expect.poll(async () => (await heldLocks(page)).filter((n) => n.startsWith("oc-job:")), { timeout: 10_000 }).toEqual([]);
  const row = page.locator(".capture__saved li").first();
  await expect(row).toContainText("2 of 3 steps saved");
  expect(await row.getAttribute("data-state")).toBe("cancelled");
  await expect(row.getByRole("button", { name: "Resume" })).toBeEnabled();
});

test("before the build the page says how long it takes on a fast card, and warns about a GPU with small buffers", async ({ page }) => {
  await scripted(page, { train: "ok" }, "weak");
  await masked(page);
  const draft = Number(await hq(page).locator("[data-estimate]").getAttribute("data-estimate"));
  expect(draft).toBeGreaterThan(30);
  expect(draft).toBeLessThan(300);
  await expect(hq(page).locator("[data-hq-reason=small_buffer]")).toBeVisible();
  await expect(build(page)).toBeEnabled(); // limited, not blocked: the user decides
  await hq(page).locator("select").selectOption("high");
  expect(Number(await hq(page).locator("[data-estimate]").getAttribute("data-estimate"))).toBeGreaterThan(draft + 100);
});

test("without WebGPU the build cannot be started and the page says why", async ({ page }) => {
  await scripted(page, { train: "ok" }, "none");
  await masked(page);
  await expect(hq(page).locator("[data-hq-reason=no_webgpu]")).toBeVisible();
  await expect(build(page)).toBeDisabled();
  await expect(hq(page).locator("[data-estimate]")).toHaveCount(0);
});
