import { expect, test } from "@playwright/test";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo, Socket } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeImage, MIME, rows, setTarget, uploadFiles, waitSettled } from "./fixtures";

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

/** A throwaway static server over dist/ that can be shut down for real, so "offline" cannot be faked by the network. */
async function serveDist() {
  const sockets = new Set<Socket>();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const file = path.resolve(DIST, rel);
    if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return {
    origin: `http://127.0.0.1:${port}`,
    async close() {
      for (const s of sockets) s.destroy();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}

test("after one visit the app loads and converts with the server gone", async ({ page }) => {
  test.skip(!fs.existsSync(path.join(DIST, "sw.js")), "run `pnpm build` first");
  const srv = await serveDist();
  try {
    await page.goto(srv.origin + "/");
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== null && navigator.serviceWorker.controller !== undefined, undefined, { timeout: 30_000 });
    // the install is all-or-nothing, so a controlling worker means the whole shell is cached
    await page.evaluate(() => navigator.serviceWorker.ready);
  } catch (e) {
    await srv.close();
    throw e;
  }
  await srv.close();

  await page.reload();
  await expect(page.locator("h1")).toBeVisible();
  await setTarget(page, "webp");
  await uploadFiles(page, { name: "offline.png", mimeType: MIME.png, buffer: await makeImage(page, MIME.png) });
  await waitSettled(page, 1);
  await expect(rows(page).nth(0)).toHaveAttribute("data-status", "done");
});

test("AVIF output still works offline although the encoder is a separate lazily loaded package", async ({ page }) => {
  test.skip(!fs.existsSync(path.join(DIST, "sw.js")), "run `pnpm build` first");
  test.skip(!fs.readdirSync(path.join(DIST, "assets")).some((f) => /^image_forge_avif/.test(f)), "this build has no separate AVIF package");
  const srv = await serveDist();
  try {
    await page.goto(srv.origin + "/");
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, undefined, { timeout: 30_000 });
  } finally {
    await srv.close();
  }
  await page.reload();
  await setTarget(page, "avif");
  await uploadFiles(page, { name: "offline.png", mimeType: MIME.png, buffer: await makeImage(page, MIME.png, 64, 64) });
  await waitSettled(page, 1, 90_000);
  await expect(rows(page).nth(0)).toHaveAttribute("data-status", "done");
});

test("the cache holds only the app's files: no /api and nothing the user converted", async ({ page }) => {
  test.skip(!fs.existsSync(path.join(DIST, "sw.js")), "run `pnpm build` first");
  const srv = await serveDist();
  try {
    await page.goto(srv.origin + "/");
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, undefined, { timeout: 30_000 });
    await uploadFiles(page, { name: "secret-name.png", mimeType: MIME.png, buffer: await makeImage(page, MIME.png) });
    await waitSettled(page, 1);
    const urls = await page.evaluate(async () => {
      const out: string[] = [];
      for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname);
      return out;
    });
    expect(urls.length).toBeGreaterThan(5);
    expect(urls.some((u) => u.startsWith("/api"))).toBe(false);
    expect(urls.some((u) => u.includes("secret-name"))).toBe(false);
    expect(urls).toContain("/index.html");
    expect(urls.some((u) => u.endsWith(".wasm"))).toBe(true);
    const names = await page.evaluate(() => caches.keys());
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^forge-[0-9a-f]{16}$/);
  } finally {
    await srv.close();
  }
});

test("a new worker deletes caches of older builds when it activates", async ({ page }) => {
  test.skip(!fs.existsSync(path.join(DIST, "sw.js")), "run `pnpm build` first");
  const srv = await serveDist();
  try {
    await page.goto(srv.origin + "/");
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, undefined, { timeout: 30_000 });
    await page.evaluate(async () => {
      await caches.open("forge-0000000000000000"); // pretend an older build left this behind
      await caches.open("unrelated-cache"); // not ours: must survive
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    });
    await page.reload(); // registers a fresh worker: install + activate run again
    await expect
      .poll(async () => (await page.evaluate(() => caches.keys())).filter((k) => k.startsWith("forge-")), { timeout: 30_000 })
      .toEqual([expect.stringMatching(/^forge-(?!0{16}$)[0-9a-f]{16}$/)]);
    expect(await page.evaluate(() => caches.keys())).toContain("unrelated-cache");
  } finally {
    await srv.close();
  }
});

test("the page declares an installable manifest", async ({ page }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBe("/manifest.webmanifest");
  const m = await (await page.request.get(href!)).json();
  expect(m).toMatchObject({ display: "standalone", start_url: "/", scope: "/" });
  expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  for (const i of m.icons) expect((await page.request.get(i.src)).ok()).toBe(true);
});

test("the worker registers and controls the page under the served headers (CSP, COEP, Trusted Types)", async ({ page }) => {
  test.skip(!fs.existsSync(path.join(DIST, "sw.js")), "run `pnpm build` first");
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Trusted Type|violat/i.test(m.text())) violations.push(m.text());
  });
  await page.goto("/");
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, undefined, { timeout: 30_000 });
  const res = await page.request.get("/sw.js");
  expect(res.ok()).toBe(true);
  expect(res.headers()["content-type"]).toMatch(/javascript/);
  expect(violations).toEqual([]);
});
