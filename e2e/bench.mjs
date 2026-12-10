// Browser benchmark of the wasm package (plain Node script; not part of the test suite).
//
//   FORGE_VERSION=local node scripts/fetch-forge.mjs      # or any pinned version: needs vendor/wasm
//   node e2e/bench.mjs --runs 5 [--sizes 1,4,12] [--targets jpeg,webp,webp-lossy,avif]
//
// Starts a throwaway static server over vendor/wasm on a random port (never 5173, nothing else listens),
// drives Microsoft Edge through playwright-core (nothing is downloaded) and prints a Markdown table of
// median wall time per conversion plus the wasm heap size after the last run (a high-water mark: wasm memory
// never shrinks). Inputs are deterministic noisy gradients encoded to PNG by the package itself.
import { chromium } from "playwright-core";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wasmDir = path.join(root, "vendor", "wasm");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const runs = Number(arg("runs", "5"));
const sizes = arg("sizes", "1,4,12").split(",").map(Number);
const targets = arg("targets", "jpeg,webp,webp-lossy,avif").split(",");
if (!Number.isInteger(runs) || runs < 1 || sizes.some((s) => !(s > 0)) ) throw new Error("bad --runs or --sizes");

const PAGE = `<!doctype html><meta charset="utf-8"><title>bench</title>
<script type="module">
import init, * as wasm from "/image_forge_wasm.js";
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
// deterministic noisy gradient (xorshift noise over a diagonal gradient), like the criterion bench inputs
function pixels(w, h) {
  const out = new Uint8Array(w * h * 4);
  let s = 0x9e3779b9;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
      const o = (y * w + x) * 4;
      const g = ((x + y) * 255) / (w + h);
      out[o] = (g + (s & 31)) & 255;
      out[o + 1] = (255 - g + ((s >> 5) & 31)) & 255;
      out[o + 2] = ((x * 255) / w + ((s >> 10) & 31)) & 255;
      out[o + 3] = 255;
    }
  }
  return out;
}
window.run = async (mp, target, runs) => {
  const exports_ = await init();
  const w = Math.round(Math.sqrt((mp * 1e6 * 4) / 3)), h = Math.round((w * 3) / 4);
  const png = wasm.convertRgba(pixels(w, h), w, h, { target: "png" });
  const times = [];
  let outBytes = 0;
  for (let i = 0; i < runs + 1; i++) {
    const t0 = performance.now();
    let out;
    if (target === "webp-lossy") {
      const p = wasm.prepare(png, { target: "webp", quality: 80 });
      const c = new OffscreenCanvas(p.width, p.height);
      c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(p.rgba.buffer, p.rgba.byteOffset, p.rgba.byteLength), p.width, p.height), 0, 0);
      out = new Uint8Array(await (await c.convertToBlob({ type: "image/webp", quality: 0.8 })).arrayBuffer());
    } else {
      out = wasm.convert(png, { target, quality: 80 });
    }
    const t = performance.now() - t0;
    outBytes = out.length;
    if (i > 0) times.push(t); // the first call is a warm-up
  }
  return { w, h, median: median(times), min: Math.min(...times), outBytes, pngBytes: png.length, heapMiB: exports_.memory.buffer.byteLength / 1048576 };
};
document.title = "ready";
</script>`;

const server = http.createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "");
  if (name === "" || name === "index.html") {
    res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
    return;
  }
  const file = path.resolve(wasmDir, name);
  if (!file.startsWith(wasmDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": file.endsWith(".wasm") ? "application/wasm" : "text/javascript" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ channel: "msedge" });
const rows = [];
try {
  for (const target of targets) {
    for (const mp of sizes) {
      // a fresh page per case: wasm memory never shrinks, so one case must not inflate the next one's heap
      const page = await browser.newPage();
      await page.goto(origin + "/");
      await page.waitForFunction(() => document.title === "ready");
      const r = await page.evaluate(([mp, target, runs]) => window.run(mp, target, runs), [mp, target, runs]);
      await page.close();
      rows.push({ target, mp, ...r });
      console.error(`${target} ${mp} MP: median ${r.median.toFixed(0)} ms`);
    }
  }
  const version = browser.version();
  const commit = (() => {
    try {
      return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root }).toString().trim();
    } catch {
      return "unknown";
    }
  })();
  console.log(`Browser: Microsoft Edge ${version}; runs per case: ${runs} (plus one warm-up); web commit ${commit}; ${new Date().toISOString().slice(0, 10)}\n`);
  console.log("| Output | Input | Median | Fastest | Output size | wasm heap after |");
  console.log("|---|---|---|---|---|---|");
  for (const r of rows) {
    const label = { jpeg: "JPEG q80", webp: "WebP (lossless, wasm)", "webp-lossy": "WebP q80 (browser encoder)", avif: "AVIF q80 (speed 6)" }[r.target] ?? r.target;
    console.log(`| ${label} | PNG ${r.w}x${r.h} (${r.mp} MP, ${(r.pngBytes / 1048576).toFixed(1)} MiB) | ${r.median.toFixed(0)} ms | ${r.min.toFixed(0)} ms | ${(r.outBytes / 1024).toFixed(0)} KiB | ${r.heapMiB.toFixed(0)} MiB |`);
  }
} finally {
  await browser.close();
  server.close();
}
