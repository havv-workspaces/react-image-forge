import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { unzipSync } from "fflate";
import {
  animatedGif, clearAll, countStatus, downloadRow, gotoApp, HOSTILE_SVG, magic, makeImage, MIME, pngFile, randomBytes,
  pageLog, readDownload, rows, SAFE_SVG, setQuality, setTarget, trackWorkerMessages, truncate, uploadFiles, uploadHugeFile,
  waitSettled, workerBytes,
} from "./fixtures";

test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  const state = await page.evaluate(() => [...document.querySelectorAll("ul.rows > li")].map((li) => `${li.getAttribute("data-status")}: ${(li.textContent ?? "").trim().slice(0, 160)}`)).catch(() => ["(page not available)"]);
  const NL = String.fromCharCode(10);
  console.log([`DIAG [${info.project.name}] ${info.title}`, `rows: ${JSON.stringify(state)}`, "log:", ...(pageLog.get(page) ?? [])].join(NL));
});

const EN_PRIVACY = "Images never leave your device. We never store or log IP addresses.";
const VI_PRIVACY = "Ảnh không bao giờ rời khỏi thiết bị của bạn. Chúng tôi không lưu và không ghi log địa chỉ IP.";

test("png to jpeg downloads a jpeg", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "jpeg");
  await uploadFiles(page, pngFile("photo.png", await makeImage(page, MIME.png)));
  await waitSettled(page, 1);
  await expect(rows(page).first()).toHaveAttribute("data-status", "done");
  const dl = await downloadRow(page, 0);
  expect(dl.name).toBe("photo.jpg");
  expect([...dl.bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
});

test("corrupt file does not stop the batch", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "webp");
  const png = await makeImage(page, MIME.png);
  await uploadFiles(page, [
    pngFile("a.png", png), pngFile("b.png", png), pngFile("cut.png", truncate(png)), pngFile("c.png", png), pngFile("d.png", png),
  ]);
  await waitSettled(page, 5);
  expect(await countStatus(page, "done")).toBe(4);
  expect(await countStatus(page, "error")).toBe(1);
  await expect(rows(page).nth(2)).toContainText(/could not be read/i);
  await expect(rows(page).nth(2)).toHaveAttribute("data-status", "error");
});

test("random bytes are refused as an unrecognised format", async ({ page }) => {
  await gotoApp(page);
  await uploadFiles(page, pngFile("x.png", randomBytes()));
  await waitSettled(page, 1);
  await expect(rows(page).first()).toContainText(/not a recognised image format/i);
});

test("oversized file is refused before reading", async ({ page }) => {
  await trackWorkerMessages(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __reads: string[] };
    w.__reads = [];
    for (const name of ["arrayBuffer", "stream", "text", "slice"] as const) {
      const orig = Blob.prototype[name] as (...a: unknown[]) => unknown;
      (Blob.prototype as unknown as Record<string, unknown>)[name] = function (this: Blob, ...a: unknown[]) {
        if (this instanceof File) w.__reads.push(this.name);
        return orig.apply(this, a);
      };
    }
  });
  await gotoApp(page);
  await uploadHugeFile(page, "huge.png", 51);
  await waitSettled(page, 1);
  await expect(rows(page).first()).toContainText(/50 MB/);
  // No job reached a worker (no ArrayBuffer of that size, nor any buffer at all), and the file was never read.
  const sizes = await workerBytes(page);
  expect(sizes.filter((n) => n >= 50 * 1024 * 1024)).toEqual([]);
  expect(sizes).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { __reads: string[] }).__reads)).not.toContain("huge.png");
});

test("zip contains unique names", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "webp");
  const png = await makeImage(page, MIME.png);
  // Same name coming from two different "folders" = two separate uploads.
  await uploadFiles(page, pngFile("photo.png", png));
  await uploadFiles(page, pngFile("photo.png", png));
  await waitSettled(page, 2);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download all (.zip)" }).click()]);
  const { name, bytes } = await readDownload(dl);
  expect(name).toBe("image-forge.zip");
  const entries = Object.keys(unzipSync(new Uint8Array(bytes))).sort();
  expect(entries).toEqual(["photo (2).webp", "photo.webp"]);
});

test("no request carries image data", async ({ page, context }) => {
  const seen: import("@playwright/test").Request[] = [];
  context.on("request", (r) => {
    if (!/^(data|blob):/.test(r.url())) seen.push(r);
  });
  // Chromium only exposes a beacon body to a request that is intercepted; answer 204 and keep the body.
  const beaconBodies = new Map<string, string[]>();
  await context.route("**/api/events", async (route) => {
    const r = route.request();
    beaconBodies.set(r.url(), [...(beaconBodies.get(r.url()) ?? []), r.postData() ?? ""]);
    await route.fulfill({ status: 204 });
  });
  await gotoApp(page);
  const origin = new URL(page.url()).origin;
  // 20 conversions reach the telemetry threshold (one beacon); pagehide flushes any remainder.
  const small = await makeImage(page, MIME.png, 16, 16);
  await uploadFiles(page, [pngFile("secret-name.png", small), ...Array.from({ length: 19 }, (_, i) => pngFile("f" + i + ".png", small))]);
  await waitSettled(page, 20);
  await page.goto("about:blank"); // pagehide flushes the telemetry beacon
  await page.waitForTimeout(500);
  const reqs = seen.flatMap((r) => {
    const base = { url: r.url(), method: r.method() };
    if (r.method() === "GET") return [{ ...base, body: null as string | null, size: 0 }];
    return (beaconBodies.get(r.url()) ?? [""]).map((b) => ({ ...base, body: b, size: Buffer.byteLength(b) }));
  });
  expect(reqs.length).toBeGreaterThan(0);
  for (const r of reqs) {
    expect(new URL(r.url).origin, r.url).toBe(origin);
    expect(r.url).not.toMatch(/secret-name/);
    if (r.method === "GET") continue;
    expect(r.method).toBe("POST");
    expect(new URL(r.url).pathname).toBe("/api/events");
    expect(r.size).toBeLessThan(8 * 1024);
    // Playwright's WebKit does not expose the body of an intercepted sendBeacon (postData() is empty), so the
    // payload shape is asserted on Chromium and Firefox and by the telemetry unit tests; URL, method and origin are still checked.
    if (r.body === "" && test.info().project.name === "webkit") continue;
    const items = JSON.parse(r.body ?? "null") as Record<string, unknown>[];
    expect(Array.isArray(items), `${r.method} ${r.url} ${r.body}`).toBe(true);
    for (const it of items) expect(Object.keys(it).sort()).toEqual(["dst", "ok", "src"]);
    expect(r.body).not.toMatch(/secret-name/);
  }
  expect(reqs.some((r) => r.method === "POST")).toBe(true);
});

test.describe("375 px layout", () => {
  for (const [label, locale, colorScheme] of [["Vietnamese", "vi-VN", "light"], ["dark mode", "en-US", "dark"], ["Vietnamese dark", "vi-VN", "dark"]] as const) {
    test(`${label} renders without horizontal scroll`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, locale, colorScheme, baseURL: process.env.PLAYWRIGHT_BASE_URL?.trim() || "http://localhost:4180" });
      const page = await ctx.newPage();
      await gotoApp(page);
      await expect(page.locator("html")).toHaveAttribute("lang", locale.startsWith("vi") ? "vi" : "en");
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
      expect(await noScroll()).toBe(true);
      await uploadFiles(page, [pngFile("a-rather-long-file-name-for-a-narrow-screen.png", await makeImage(page, MIME.png)), pngFile("cut.png", truncate(await makeImage(page, MIME.png)))]);
      await waitSettled(page, 2);
      expect(await noScroll()).toBe(true);
      await ctx.close();
    });
  }
});

test("animated gif shows the first-frame notice", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "png");
  await uploadFiles(page, { name: "anim.gif", mimeType: MIME.gif, buffer: animatedGif() });
  await waitSettled(page, 1);
  await expect(rows(page).first()).toHaveAttribute("data-status", "done");
  await expect(rows(page).first().locator(".notice")).toContainText("only the first frame");
  expect(magic.png((await downloadRow(page, 0)).bytes)).toBe(true);
});

test("svg input converts", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "png");
  await uploadFiles(page, { name: "logo.svg", mimeType: MIME.svg, buffer: Buffer.from(SAFE_SVG) });
  await waitSettled(page, 1);
  await expect(rows(page).first()).toHaveAttribute("data-status", "done");
  const dl = await downloadRow(page, 0);
  expect(magic.png(dl.bytes)).toBe(true);
  expect(dl.name).toBe("logo.png");
  expect(dl.bytes.readUInt32BE(16)).toBe(1024); // default raster width
});

test("hostile svg ends in an error row, not a hang", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "png");
  await uploadFiles(page, { name: "tall.svg", mimeType: MIME.svg, buffer: Buffer.from(HOSTILE_SVG) });
  await waitSettled(page, 1, 15_000);
  await expect(rows(page).first()).toHaveAttribute("data-status", "error");
});

test.skip("watchdog kills a stuck job", () => {
  // Skipped on purpose: the real wasm cannot be made to hang cheaply and no test hook may be added to
  // production code. The 60 s watchdog, respawn budget and worker_timeout path are covered by
  // src/forge/pool.test.ts (fake workers + fake timers).
});

test("quality slider changes output size", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "jpeg");
  const png = await makeImage(page, MIME.png, 480, 360);
  await setQuality(page, 20);
  await uploadFiles(page, pngFile("q.png", png));
  await waitSettled(page, 1);
  const low = await downloadRow(page, 0);
  await clearAll(page);
  await setQuality(page, 95);
  await uploadFiles(page, pngFile("q.png", png));
  await waitSettled(page, 1);
  const high = await downloadRow(page, 0);
  expect(magic.jpeg(low.bytes) && magic.jpeg(high.bytes)).toBe(true);
  expect(high.bytes.length).toBeGreaterThan(low.bytes.length);
});

test("avif output works", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "avif");
  await uploadFiles(page, pngFile("photo.png", await makeImage(page, MIME.png, 160, 120)));
  await waitSettled(page, 1, 60_000);
  await expect(rows(page).first()).toHaveAttribute("data-status", "done");
  const dl = await downloadRow(page, 0);
  expect(dl.name).toBe("photo.avif");
  expect(magic.avif(dl.bytes)).toBe(true);
});

test("webp lossy quality", async ({ page }) => {
  await gotoApp(page);
  await setTarget(page, "webp");
  const png = await makeImage(page, MIME.png, 480, 360);
  await setQuality(page, 50);
  await uploadFiles(page, pngFile("w.png", png));
  await waitSettled(page, 1);
  const lowRow = rows(page).first();
  const noticeLow = await lowRow.locator(".notice").count();
  const low = await downloadRow(page, 0);
  await clearAll(page);
  await setQuality(page, 100);
  await uploadFiles(page, pngFile("w.png", png));
  await waitSettled(page, 1);
  const high = await downloadRow(page, 0);
  expect(magic.webp(low.bytes) && magic.webp(high.bytes)).toBe(true);
  const fallback = noticeLow > 0 || (await rows(page).first().locator(".notice").count()) > 0;
  if (fallback) {
    await expect(page.locator(".notice").first()).toContainText(/lossless WebP/i);
  } else {
    expect(low.bytes.length).not.toBe(high.bytes.length);
  }
});

test("privacy line is visible in EN and VI exactly", async ({ page }) => {
  await gotoApp(page);
  await expect(page.locator(".privacy")).toBeVisible();
  expect((await page.locator(".privacy").innerText()).trim()).toBe(EN_PRIVACY);
  await page.locator('.seg__btn[lang="vi"]').click();
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(page.locator(".privacy")).toBeVisible();
  expect((await page.locator(".privacy").innerText()).trim()).toBe(VI_PRIVACY);
});

// `vite preview` does not apply public/_headers; this runs only against the Worker (PLAYWRIGHT_BASE_URL).
test("security headers present", async ({ request }) => {
  test.skip(!process.env.PLAYWRIGHT_BASE_URL?.trim(), "needs wrangler dev / a deployed Worker");
  const res = await request.get("/");
  expect(res.status()).toBe(200);
  const h = res.headers();
  const csp = h["content-security-policy"] ?? "";
  for (const part of ["default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:", "connect-src 'self'", "object-src 'none'", "frame-ancestors 'none'"]) {
    expect(csp).toContain(part);
  }
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("no-referrer");
  expect(h["permissions-policy"]).toBe("camera=(), microphone=(), geolocation=()");
  expect(h["strict-transport-security"]).toBe("max-age=31536000");
  // Only POST /api/events exists; no SPA fallback for other API paths.
  expect((await request.get("/api/foo")).status()).toBe(404);
});

// Temporary diagnostic: for each target, does the download event fire and does the file finish writing? (each phase has its own timeout)
test("diag: download phases per target", async ({ page }) => {
  test.setTimeout(90_000);
  test.skip(test.info().retry > 0, "diagnostic runs once");
  await gotoApp(page);
  const png = await makeImage(page, MIME.png, 160, 120);
  // Printed immediately, so a hang still shows how far the test got.
  const stage = (s: string) => console.log("DLSTAGE [" + test.info().project.name + "] " + s);
  const out = { push: stage };
  const within = async <T,>(p: Promise<T>, ms: number): Promise<T | "TIMEOUT"> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const t = new Promise<"TIMEOUT">((res) => { timer = setTimeout(() => res("TIMEOUT"), ms); });
    try { return await Promise.race([p, t]); } finally { clearTimeout(timer); }
  };
  for (const target of ["png", "webp"]) {
    stage(`${target}: start`);
    await setTarget(page, target);
    if ((await rows(page).count()) > 0) await clearAll(page);
    stage(`${target}: uploading`);
    await uploadFiles(page, pngFile("t.png", png));
    await waitSettled(page, 1, 30_000);
    stage(`${target}: converted, clicking download`);
    const t0 = Date.now();
    const evt = page.waitForEvent("download", { timeout: 6_000 }).catch(() => null);
    // noWaitAfter: do not wait for the navigation Firefox schedules for some downloads; we inspect the result ourselves.
    const click = await rows(page).first().getByRole("button", { name: /^Download / }).click({ timeout: 10_000, noWaitAfter: true }).then(() => "clicked", (e: unknown) => "click-failed:" + String(e).slice(0, 60));
    stage(`${target}: click returned (${click}) after ${Date.now() - t0}ms; url=${page.url().slice(0, 40)} tabs=${page.context().pages().length}`);
    const dl = await evt;
    const tEvt = Date.now() - t0;
    stage(`${target}: download event ${dl ? "fired" : "did not fire"} after ${tEvt}ms`);
    let fin = "no-event";
    let size = -1;
    if (dl) {
      const path = await within(dl.path(), 10_000);
      fin = path === "TIMEOUT" ? "path-TIMEOUT" : `ok:${String(await dl.failure())}`;
      if (typeof path === "string") size = fs.statSync(path).size;
    }
    const url = page.url().slice(0, 40);
    out.push(`${target}: ${click} event=${dl ? `${tEvt}ms name=${dl.suggestedFilename()}` : "none"} finish=${fin} bytes=${size} pageUrl=${url} tabs=${page.context().pages().length}`);
  }
});
