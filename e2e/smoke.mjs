// Browser smoke check for the converter UI (plain Node script; the Playwright Test suite is separate).
//
//   pnpm build && node e2e/smoke.mjs
//
// Needs Microsoft Edge installed (playwright-core drives it; nothing is downloaded). It starts
// `vite preview` on port 4180 itself, or reuses a server that is already listening there.
// Screenshots go to $SMOKE_SHOTS (default: ./test-results/ui). Exit code 1 if any check fails.
import { chromium } from "playwright-core";
import { preview } from "vite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 4180;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SMOKE_SHOTS || path.join(root, "test-results", "ui");
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  [" + detail + "]" : ""}`);
}

// CSP and friends from public/_headers, applied to every response so violations show up here.
function loadHeaders() {
  const out = {};
  for (const line of fs.readFileSync(path.join(root, "dist", "_headers"), "utf8").split(/\r?\n/)) {
    const m = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line);
    if (m && m[1] !== "Strict-Transport-Security") out[m[1]] = m[2].trim();
  }
  return out;
}

let server = null;
try {
  const r = await fetch(ORIGIN);
  if (!r.ok) throw new Error("not ok");
} catch {
  server = await preview({ root, preview: { host: "127.0.0.1", port: PORT, strictPort: true, open: false } });
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
const securityHeaders = loadHeaders();
const requests = [];
const problems = [];

async function newContext(opts = {}) {
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 }, ...opts });
  await ctx.route("**/*", async (route) => {
    if (route.request().url().startsWith("data:") || route.request().url().startsWith("blob:")) return route.continue();
    const resp = await route.fetch();
    await route.fulfill({ response: resp, headers: { ...resp.headers(), ...securityHeaders } });
  });
  ctx.on("request", (req) => requests.push({ url: req.url(), method: req.method(), body: req.postData() }));
  ctx.on("weberror", (e) => problems.push("weberror: " + e.error().message));
  return ctx;
}

async function newPage(ctx) {
  const page = await ctx.newPage();
  page.on("console", (m) => {
    const text = m.text();
    if (m.type() === "error" && !/api\/events/.test(text + (m.location()?.url ?? ""))) problems.push("console: " + text);
  });
  page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
  await page.addInitScript(() => {
    window.__reads = [];
    for (const name of ["arrayBuffer", "stream", "text", "slice"]) {
      const orig = Blob.prototype[name];
      Blob.prototype[name] = function (...a) {
        if (this instanceof File) window.__reads.push(this.name);
        return orig.apply(this, a);
      };
    }
  });
  return page;
}

// Tiny image fixtures, generated inside the page (no binary files are committed).
async function makeImage(page, type, w = 320, h = 240) {
  const b64 = await page.evaluate(
    async ([type, w, h]) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d");
      const grad = g.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, "#0ea5e9");
      grad.addColorStop(1, "#f97316");
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#fff";
      g.fillRect(w / 4, h / 4, w / 2, h / 2);
      const blob = await new Promise((r) => c.toBlob(r, type, 0.9));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (const b of buf) s += String.fromCharCode(b);
      return btoa(s);
    },
    [type, w, h],
  );
  return Buffer.from(b64, "base64");
}

const png = (name, buffer) => ({ name, mimeType: "image/png", buffer });
const rows = (page) => page.locator("ul.rows > li");
const countStatus = (page, s) => page.locator(`ul.rows > li[data-status="${s}"]`).count();
async function waitSettled(page, expected, timeout = 60000) {
  await page.waitForFunction(
    (n) => {
      const li = document.querySelectorAll("ul.rows > li");
      const settled = document.querySelectorAll('ul.rows > li[data-status="done"], ul.rows > li[data-status="error"]');
      return li.length === n && settled.length === n;
    },
    expected,
    { timeout },
  );
}
async function clearAll(page) {
  const btn = page.getByRole("button", { name: /Clear all|Xóa tất cả/ });
  if (await btn.count()) await btn.click();
}
async function setTarget(page, target) {
  await page.locator(".options select").first().selectOption(target);
}
async function downloadRow(page, index) {
  const [dl] = await Promise.all([page.waitForEvent("download"), rows(page).nth(index).locator(".icon-btn--accent").click()]);
  const file = await dl.path();
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(file) };
}
const magic = {
  png: (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  webp: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP",
  avif: (b) => b.subarray(4, 8).toString() === "ftyp" && /avif|avis/.test(b.subarray(8, 32).toString("latin1")),
  gif: (b) => b.subarray(0, 3).toString() === "GIF",
  bmp: (b) => b.subarray(0, 2).toString() === "BM",
};

async function noHorizontalScroll(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}

try {
  // ---------- defaults: language and theme come from the browser ----------
  {
    const ctx = await newContext({ locale: "vi-VN", colorScheme: "dark" });
    const page = await newPage(ctx);
    await page.goto(ORIGIN);
    await page.getByRole("heading", { level: 1 }).waitFor();
    check("vi-VN browser defaults to Vietnamese", (await page.locator("html").getAttribute("lang")) === "vi");
    check("VI privacy line exact", (await page.locator(".privacy").innerText()).trim() === "Ảnh không bao giờ rời khỏi thiết bị của bạn. Chúng tôi không lưu và không ghi log địa chỉ IP.");
    check("dark scheme defaults to dark theme", (await page.locator("html").getAttribute("data-theme")) === "dark");
    check("no localStorage written before interaction", (await page.evaluate(() => localStorage.length)) === 0);
    await ctx.close();
  }

  const ctx = await newContext({ locale: "en-US", colorScheme: "light" });
  const page = await newPage(ctx);
  await page.goto(ORIGIN);
  await page.getByRole("heading", { level: 1 }).waitFor();
  check("EN default, light theme", (await page.locator("html").getAttribute("lang")) === "en" && (await page.locator("html").getAttribute("data-theme")) === "light");
  check("EN privacy line exact", (await page.locator(".privacy").innerText()).trim() === "Images never leave your device. We never store or log IP addresses.");
  check("brand is image-forge", (await page.locator(".brand__name").innerText()) === "image-forge");

  // ---------- keyboard: drop zone is reachable and opens the chooser ----------
  await page.keyboard.press("Tab");
  let focusedIds = [];
  for (let i = 0; i < 5; i++) {
    focusedIds.push(await page.evaluate(() => document.activeElement?.id || document.activeElement?.className || ""));
    if (focusedIds.at(-1) === "drop-button") break;
    await page.keyboard.press("Tab");
  }
  check("drop zone reachable with Tab", focusedIds.includes("drop-button"), focusedIds.join(","));
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  check("drop zone shows a focus outline", outline !== "none");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("Enter")]);
  check("Enter on the drop zone opens the file chooser", !!chooser && chooser.isMultiple());
  const accept = await page.locator('input[type="file"]').getAttribute("accept");
  check("accept includes image/avif and .svg", /image\/avif/.test(accept) && /\.svg/.test(accept));

  // ---------- format matrix: PNG -> each target, magic numbers of the download ----------
  const pngBytes = await makeImage(page, "image/png");
  const input = page.locator('input[type="file"]');
  const out = {};
  for (const target of ["webp", "jpeg", "png", "avif", "gif", "bmp"]) {
    await clearAll(page);
    await setTarget(page, target);
    await input.setInputFiles(png("photo.png", pngBytes));
    await waitSettled(page, 1);
    const status = await rows(page).first().getAttribute("data-status");
    if (status !== "done") {
      check(`png -> ${target}`, false, "row status " + status + ": " + (await rows(page).first().innerText()).replace(/\s+/g, " "));
      continue;
    }
    const dl = await downloadRow(page, 0);
    out[target] = dl.bytes;
    check(`png -> ${target}: magic number and name`, magic[target](dl.bytes) && dl.name === `photo.${target === "jpeg" ? "jpg" : target}`, `${dl.name} ${dl.bytes.length} B`);
  }
  if (out.webp) {
    const head = out.webp.toString("latin1");
    check("lossy WebP at quality 80 (VP8 chunk, not VP8L) on Edge", head.includes("VP8 ") && !head.includes("VP8L"), head.slice(12, 16) + " " + out.webp.length + " B");
  }

  // ---------- AVIF input is decoded by the browser, then converted ----------
  if (out.avif) {
    await clearAll(page);
    await setTarget(page, "png");
    await input.setInputFiles({ name: "round.avif", mimeType: "image/avif", buffer: out.avif });
    await waitSettled(page, 1);
    const st = await rows(page).first().getAttribute("data-status");
    if (st === "done") {
      const dl = await downloadRow(page, 0);
      check("avif -> png via browser decode", magic.png(dl.bytes), dl.name);
    } else check("avif -> png via browser decode", false, (await rows(page).first().innerText()).replace(/\s+/g, " "));
  }

  // ---------- quality slider only for lossy targets; SVG width only with an SVG row ----------
  await clearAll(page);
  await setTarget(page, "png");
  check("quality hidden for PNG", (await page.locator('input[type="range"]').count()) === 0);
  await setTarget(page, "jpeg");
  check("quality visible for JPEG, default 80", (await page.locator('input[type="range"]').inputValue()) === "80");
  check("SVG width hidden without SVG rows", (await page.getByLabel("SVG raster width (px)").count()) === 0);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="64" height="48" fill="#06c"/><circle cx="32" cy="24" r="16" fill="#fc0"/></svg>';
  await input.setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) });
  await page.getByLabel("SVG raster width (px)").waitFor();
  check("SVG width shown with an SVG row, default 1024", (await page.getByLabel("SVG raster width (px)").inputValue()) === "1024");
  await page.getByLabel("SVG raster width (px)").fill("128");
  await setTarget(page, "png");
  await rows(page).first().locator("select").selectOption("png");
  await waitSettled(page, 1);
  if ((await rows(page).first().getAttribute("data-status")) === "done") {
    const dl = await downloadRow(page, 0);
    // PNG IHDR width at bytes 16..20
    check("SVG rasterised at the chosen width (128)", magic.png(dl.bytes) && dl.bytes.readUInt32BE(16) === 128, "width " + dl.bytes.readUInt32BE(16));
  } else check("SVG rasterised at the chosen width (128)", false, (await rows(page).first().innerText()).replace(/\s+/g, " "));

  // ---------- resize ----------
  await clearAll(page);
  await setTarget(page, "png");
  await page.getByLabel("Resize").check();
  await page.getByLabel("Max width (px)").fill("100");
  await input.setInputFiles(png("big.png", pngBytes));
  await waitSettled(page, 1);
  if ((await rows(page).first().getAttribute("data-status")) === "done") {
    const dl = await downloadRow(page, 0);
    check("resize max width 100 -> PNG width 100", dl.bytes.readUInt32BE(16) === 100, "width " + dl.bytes.readUInt32BE(16));
  } else check("resize max width 100", false);
  await page.getByLabel("Resize").uncheck();

  // ---------- batch: duplicate names, corrupt file, oversized file, ZIP ----------
  await clearAll(page);
  await setTarget(page, "webp");
  const jpgBytes = await makeImage(page, "image/jpeg");
  const noise = Buffer.alloc(2048);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 7919 + 13) & 0xff;
  await page.evaluate(() => (window.__reads.length = 0));
  await input.setInputFiles([
    png("photo.png", pngBytes),
    { name: "photo.jpg", mimeType: "image/jpeg", buffer: jpgBytes },
    png("photo.png", pngBytes),
    png("x.png", noise),
    png("cut.png", pngBytes.subarray(0, 200)),
    { name: "pic.jpg", mimeType: "image/jpeg", buffer: jpgBytes },
  ]);
  // 51 MB file created inside the page; it must be refused from File.size and never read.
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(51 * 1024 * 1024)], "huge.png", { type: "image/png" }));
    const el = document.querySelector('input[type="file"]');
    el.files = dt.files;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await waitSettled(page, 7);
  const text = async (i) => (await rows(page).nth(i).innerText()).replace(/\s+/g, " ");
  check("batch: 4 done, 3 error", (await countStatus(page, "done")) === 4 && (await countStatus(page, "error")) === 3, `${await countStatus(page, "done")} done`);
  check("random bytes named x.png are refused as an unrecognised format", /not a recognised image format/i.test(await text(3)), await text(3));
  check("truncated PNG shows the corrupt message, rest of the batch completed", /could not be read/i.test(await text(4)), await text(4));
  check("oversized file refused with the 50 MB message", /50 MB/.test(await text(6)), await text(6));
  const reads = await page.evaluate(() => window.__reads);
  check("oversized file was never read", !reads.includes("huge.png"), "reads: " + [...new Set(reads)].join(","));
  const zipBtn = page.getByRole("button", { name: "Download all (.zip)" });
  check("Download all (.zip) visible with >= 2 done", (await zipBtn.count()) === 1);
  const [zdl] = await Promise.all([page.waitForEvent("download"), zipBtn.click()]);
  const zip = fs.readFileSync(await zdl.path());
  const names = ["photo.webp", "photo (2).webp", "photo (3).webp", "pic.webp"].map((n) => [n, zip.includes(Buffer.from(n))]);
  check("ZIP is a zip with unique names (photo.webp, photo (2).webp)", zip.subarray(0, 2).toString() === "PK" && names.every(([, ok]) => ok), JSON.stringify(names.filter(([, ok]) => !ok)));
  check("ZIP file name", zdl.suggestedFilename() === "image-forge.zip");

  // per-row target change requeues only that row
  await rows(page).first().locator("select").selectOption("png");
  await page.waitForFunction(() => document.querySelector("ul.rows > li .status--done") && true);
  await waitSettled(page, 7);
  const dl0 = await downloadRow(page, 0);
  check("per-row target change reconverts that row", magic.png(dl0.bytes), dl0.name);

  // ---------- paste and drag and drop ----------
  await clearAll(page);
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "pasted.png", { type: "image/png" }));
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, pngBytes.toString("base64"));
  await waitSettled(page, 1);
  check("paste adds a row", (await rows(page).count()) === 1);
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "dropped.png", { type: "image/png" }));
    window.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, pngBytes.toString("base64"));
  check("drag-over state is exposed (text and border change)", (await page.locator(".drop").getAttribute("data-dragging")) === "true" && /Release/.test(await page.locator(".drop__title").innerText()));
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "dropped.png", { type: "image/png" }));
    window.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, pngBytes.toString("base64"));
  await waitSettled(page, 2);
  check("drop adds a row and clears the drag state", (await rows(page).count()) === 2 && (await page.locator(".drop").getAttribute("data-dragging")) === "false");

  // ---------- focus management on remove, live region ----------
  await rows(page).first().locator("[data-remove]").focus();
  await page.keyboard.press("Enter");
  const focusOk = await page.evaluate(() => document.activeElement?.hasAttribute("data-remove") || document.activeElement?.id === "drop-button");
  check("focus moves to a sensible control after remove", focusOk);
  check("live region is polite and populated", (await page.locator('[role="status"]').getAttribute("aria-live")) === "polite" && (await page.locator('[role="status"]').innerText()).length > 0);
  check("storage keys limited to lang/theme", (await page.evaluate(() => Object.keys(localStorage).every((k) => k === "lang" || k === "theme"))));

  // ---------- language and theme toggles persist ----------
  await page.getByRole("button", { name: "VI", exact: true }).click();
  check("VI toggle updates <html lang> and stores lang", (await page.locator("html").getAttribute("lang")) === "vi" && (await page.evaluate(() => localStorage.getItem("lang"))) === "vi");
  await page.getByRole("button", { name: "Chuyển sang giao diện tối" }).click();
  check("theme toggle stores theme", (await page.locator("html").getAttribute("data-theme")) === "dark" && (await page.evaluate(() => localStorage.getItem("theme"))) === "dark");
  await page.reload();
  check("language and theme survive reload (no flash: set before paint)", (await page.locator("html").getAttribute("lang")) === "vi" && (await page.locator("html").getAttribute("data-theme")) === "dark");

  // ---------- responsive: no horizontal scroll, screenshots in both themes ----------
  const sizes = [[375, 812], [768, 1024], [1440, 900]];
  for (const lang of ["EN", "VI"]) {
    await page.getByRole("button", { name: lang, exact: true }).click();
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
      await page.waitForTimeout(350); // let the colour transition finish before screenshots
      for (const [w, h] of sizes) {
        await page.setViewportSize({ width: w, height: h });
        await clearAll(page);
        await page.getByRole("button", { name: /Clear all|Xóa tất cả/ }).count();
        await input.setInputFiles([
          png("holiday-photo-with-a-really-long-file-name-for-wrapping-0001.png", pngBytes),
          { name: "logo.jpg", mimeType: "image/jpeg", buffer: jpgBytes },
          png("broken.png", noise),
        ]);
        await waitSettled(page, 3);
        check(`no horizontal scroll ${lang} ${theme} ${w}px`, await noHorizontalScroll(page));
        if (lang === "EN" || (theme === "light" && w === 375)) await page.screenshot({ path: path.join(SHOTS, `ui-${lang.toLowerCase()}-${theme}-${w}.png`), fullPage: true });
      }
    }
  }
  const tap = await page.evaluate(() => {
    const small = [];
    // checkboxes are exempt: their <label> (min-height 44px) is the real tap target
    for (const el of document.querySelectorAll("button, select, input:not([hidden]):not([type=file]):not([type=checkbox])")) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.height < 44 || r.width < 24)) small.push(el.tagName + "." + el.className + " " + Math.round(r.width) + "x" + Math.round(r.height));
    }
    return small;
  });
  check("interactive targets >= 44px tall", tap.length === 0, tap.join("; "));

  // ---------- 200 rows stay responsive ----------
  await page.setViewportSize({ width: 1280, height: 900 });
  await clearAll(page);
  const t0 = Date.now();
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    for (let i = 0; i < 200; i++) dt.items.add(new File([bytes], `bulk-${i}.png`, { type: "image/png" }));
    const el = document.querySelector('input[type="file"]');
    el.files = dt.files;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, pngBytes.toString("base64"));
  await waitSettled(page, 200, 120000);
  const bulkMs = Date.now() - t0;
  const longTaskMs = await page.evaluate(() => new Promise((res) => { const s = performance.now(); requestAnimationFrame(() => res(performance.now() - s)); }));
  check("200 files convert and the page stays responsive", (await countStatus(page, "done")) === 200 && longTaskMs < 500, `${bulkMs} ms total, next frame after ${Math.round(longTaskMs)} ms`);
  await clearAll(page);

  // ---------- privacy: network ----------
  await page.goto("about:blank").catch(() => {});
  await ctx.close();
  const external = requests.filter((r) => !r.url.startsWith(ORIGIN));
  const nonGet = requests.filter((r) => r.method !== "GET" && !(r.method === "POST" && r.url === ORIGIN + "/api/events"));
  check("every request is same-origin", external.length === 0, external.map((r) => r.url).slice(0, 3).join(", "));
  check("only GET plus POST /api/events", nonGet.length === 0, nonGet.map((r) => r.method + " " + r.url).join(", "));
  const events = requests.filter((r) => r.method === "POST");
  const bodies = events.map((r) => r.body ?? "");
  check("telemetry bodies carry only src/dst/ok", bodies.every((b) => !b || JSON.parse(b).every((i) => Object.keys(i).sort().join() === "dst,ok,src")), `${events.length} beacon(s)`);
  check("no file name or image data in any request", !requests.some((r) => /photo|logo|broken|bulk|huge/.test((r.body ?? "") + new URL(r.url).search)));
  check("no console errors, page errors or CSP violations", problems.length === 0, problems.slice(0, 3).join(" | "));
} catch (e) {
  check("script completed", false, e instanceof Error ? e.stack : String(e));
} finally {
  await browser.close();
  if (server) await new Promise((r) => server.httpServer.close(r));
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
