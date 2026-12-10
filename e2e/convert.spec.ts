import { expect, test } from "@playwright/test";
import { unzipSync } from "fflate";
import {
  animatedGif, bigPng, clearAll, countStatus, downloadRow, gotoApp, HOSTILE_SVG, magic, makeImage, MIME, pngFile, randomBytes,
  pageLog, readDownload, rows, SAFE_SVG, setQuality, setTarget, trackWorkerMessages, truncate, uploadFiles, uploadHugeFile,
  waitSettled, workerBytes,
} from "./fixtures";

test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  // A page stuck mid-navigation never answers evaluate(); do not let this diagnostic eat the rest of the test timeout.
  const read = page.evaluate(() => [...document.querySelectorAll("ul.rows > li")].map((li) => `${li.getAttribute("data-status")}: ${(li.textContent ?? "").trim().slice(0, 160)}`)).catch(() => ["(page not available)"]);
  const state = await Promise.race([read, new Promise<string[]>((res) => setTimeout(() => res(["(page did not answer within 3 s)"]), 3_000))]);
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
  // the in-memory path (Firefox, Safari): Chromium's save picker is removed so this does not open a native dialog
  await page.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).showSaveFilePicker;
  });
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
  // Record every beacon body inside the page: Playwright's WebKit cannot read the body of an intercepted sendBeacon,
  // so the payload is checked from this record in all browsers.
  await page.addInitScript(() => {
    const w = window as unknown as { __beacons: string[] };
    w.__beacons = [];
    const orig = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
      if (data instanceof Blob) void data.text().then((t) => w.__beacons.push(t));
      else w.__beacons.push(String(data));
      return orig(url, data);
    };
  });
  await gotoApp(page);
  const origin = new URL(page.url()).origin;
  // 20 conversions reach the telemetry threshold (one beacon); pagehide flushes any remainder.
  const small = await makeImage(page, MIME.png, 16, 16);
  await uploadFiles(page, [pngFile("secret-name.png", small), ...Array.from({ length: 19 }, (_, i) => pngFile("f" + i + ".png", small))]);
  await waitSettled(page, 20);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __beacons: string[] }).__beacons.length)).toBeGreaterThan(0);
  const recorded = await page.evaluate(() => (window as unknown as { __beacons: string[] }).__beacons);
  for (const body of recorded) {
    expect(Buffer.byteLength(body)).toBeLessThan(8 * 1024);
    const items = JSON.parse(body) as Record<string, unknown>[];
    expect(Array.isArray(items)).toBe(true);
    expect(items.length).toBeGreaterThan(0);
    for (const it of items) expect(Object.keys(it).sort()).toEqual(["dst", "ok", "src"]);
    expect(body).not.toMatch(/secret-name/);
  }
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
    // Playwright's WebKit does not expose the body of an intercepted sendBeacon (postData() is empty); the payload
    // shape of those beacons was already asserted above from the in-page record, so only URL, method and origin remain.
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
      // English is the default whatever the browser locale; Vietnamese is an explicit choice.
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      if (locale.startsWith("vi")) {
        await page.locator('.seg__btn[lang="vi"]').click();
        await expect(page.locator("html")).toHaveAttribute("lang", "vi");
      }
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme === "dark" ? "starry" : "notebook");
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
  // On Firefox the file is saved and opened in a tab; its bytes are read from the saved file, so the check is the same everywhere.
  if (dl.shownInTab) expect(dl.shownInTab.contentType).toBe("image/avif");
  expect(dl.bytes.length).toBeGreaterThan(0);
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
  // Second conversion on a fresh page: on Firefox the first page is left with a download navigation that never
  // completes after a .webp is saved and opened in a tab, and further clicks on it hang (observed on CI).
  const page2 = await page.context().newPage();
  await gotoApp(page2);
  await setTarget(page2, "webp");
  await setQuality(page2, 100);
  await uploadFiles(page2, pngFile("w.png", png));
  await waitSettled(page2, 1);
  const noticeHigh = await rows(page2).first().locator(".notice").count();
  const high = await downloadRow(page2, 0);
  const fallback = noticeLow > 0 || noticeHigh > 0;
  if (fallback) {
    await expect(page2.locator(".notice").first()).toContainText(/lossless WebP/i);
  }
  // On Firefox the file is saved and opened in a tab; its bytes are read from the saved file, so the checks are the same everywhere.
  for (const f of [low, high]) if (f.shownInTab) expect(f.shownInTab.contentType).toBe("image/webp");
  expect(low.bytes.length).toBeGreaterThan(0);
  expect(high.bytes.length).toBeGreaterThan(0);
  expect(magic.webp(low.bytes) && magic.webp(high.bytes)).toBe(true);
  if (!fallback) expect(low.bytes.length).not.toBe(high.bytes.length);
});

// Needs the real headers (wrangler dev / deployed): vite preview does not apply public/_headers.
test("page is cross-origin isolated, Trusted Types block foreign workers, conversion still works", async ({ page, browserName }) => {
  test.skip(!process.env.PLAYWRIGHT_BASE_URL?.trim(), "needs wrangler dev / a deployed Worker");
  await gotoApp(page);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  if (browserName === "chromium") {
    const message = await page.evaluate(() => {
      try {
        new Worker("https://example.com/x.js");
        return "created";
      } catch (e) {
        return (e as Error).message;
      }
    });
    expect(message).toBe("Blocked script URL by the Trusted Types policy");
  }
  await setTarget(page, "webp");
  await uploadFiles(page, pngFile("iso.png", await makeImage(page, MIME.png)));
  await waitSettled(page, 1);
  await expect(rows(page).first()).toHaveAttribute("data-status", "done");
});

test.describe("thumbnails", () => {
  const thumb = (page: import("@playwright/test").Page, i = 0) => rows(page).nth(i).locator(".row__thumb img");
  const size = (page: import("@playwright/test").Page, i = 0) => thumb(page, i).evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight]);

  test("a decodable source gets a small preview whose short side is twice the box", async ({ page }) => {
    await gotoApp(page);
    await uploadFiles(page, [pngFile("wide.png", await makeImage(page, MIME.png, 400, 100)), pngFile("tall.png", await makeImage(page, MIME.png, 100, 400))]);
    await expect(thumb(page, 0)).toBeVisible();
    await expect(thumb(page, 1)).toBeVisible();
    expect(await size(page, 0)).toEqual([192, 96]);
    expect(await size(page, 1)).toEqual([96, 192]);
  });

  test("a file over 8 MiB (no longer limited) still gets a preview", async ({ page }) => {
    await gotoApp(page);
    const big = bigPng(2400, 1200);
    expect(big.length).toBeGreaterThan(8 * 1024 * 1024);
    await uploadFiles(page, pngFile("big.png", big));
    await expect(thumb(page)).toBeVisible({ timeout: 30_000 });
    const [w, h] = await size(page);
    expect(Math.min(w!, h!)).toBe(96);
  });

  test("a tiny file that declares a gigantic canvas gets the icon (no decode attempted) and is refused by the converter", async ({ page }) => {
    await gotoApp(page);
    // 8-bit grey PNG header declaring 30000 x 30000 (900 MP) with no pixel data: far over the 50 MP rule.
    const header = Buffer.from("89504e470d0a1a0a0000000d49484452000075300000753008000000", "hex");
    await uploadFiles(page, pngFile("huge-canvas.png", header));
    await waitSettled(page, 1);
    await expect(rows(page).first()).toHaveAttribute("data-status", "error");
    await expect(thumb(page)).toHaveCount(0);
  });

  test("a source that is not decodable falls back to the icon and the row still converts", async ({ page }) => {
    await gotoApp(page);
    await uploadFiles(page, { name: "logo.svg", mimeType: MIME.svg, buffer: Buffer.from(SAFE_SVG) });
    await waitSettled(page, 1);
    await expect(rows(page).first()).toHaveAttribute("data-status", "done");
    await expect(thumb(page)).toHaveCount(0);
  });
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
  for (const part of ["default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:", "connect-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "require-trusted-types-for 'script'", "trusted-types default"]) {
    expect(csp).toContain(part);
  }
  expect(h["cross-origin-opener-policy"]).toBe("same-origin");
  expect(h["cross-origin-embedder-policy"]).toBe("require-corp");
  expect(h["cross-origin-resource-policy"]).toBe("same-origin");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("no-referrer");
  expect(h["permissions-policy"]).toBe("camera=(), microphone=(), geolocation=()");
  expect(h["strict-transport-security"]).toBe("max-age=31536000");
  // Only POST /api/events exists; no SPA fallback for other API paths.
  expect((await request.get("/api/foo")).status()).toBe(404);
});
