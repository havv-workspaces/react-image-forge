// Browser benchmark: single-thread AVIF package against the multi-threaded one (plain Node script, not a test).
//
//   node e2e/bench-avif-mt.mjs --st <stable pkg dir> --mt <threads pkg dir> [--runs 3] [--sizes 1,4,12] [--threads 4]
//
// Throwaway static server on a random port (never 5173) with COOP/COEP so SharedArrayBuffer works; Microsoft
// Edge through playwright-core (nothing is downloaded). Both packages encode the same RGBA pixels (a
// deterministic noisy gradient) in a fresh page per case; the first call is a warm-up.
import { chromium } from "playwright-core";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const st = path.resolve(arg("st", ""));
const mt = path.resolve(arg("mt", ""));
const runs = Number(arg("runs", "3"));
const sizes = arg("sizes", "1,4,12").split(",").map(Number);
const threadList = arg("threads", "4").split(",").map(Number);
for (const d of [st, mt]) if (!fs.existsSync(d)) throw new Error(`missing package dir ${d}`);

const WORKER = `
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
function pixels(w, h) {
  const out = new Uint8Array(w * h * 4);
  let s = 0x9e3779b9;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    const o = (y * w + x) * 4, g = ((x + y) * 255) / (w + h);
    out[o] = (g + (s & 31)) & 255; out[o + 1] = (255 - g + ((s >> 5) & 31)) & 255;
    out[o + 2] = ((x * 255) / w + ((s >> 10) & 31)) & 255; out[o + 3] = 255;
  }
  return out;
}
// The encode runs in a worker, like the app: the main thread may not block on Atomics.wait.
self.onmessage = async ({ data: { kind, mp, runs, threads } }) => {
  try {
    const mod = kind === "mt" ? await import("/mt/image_forge_avif_mt.js") : await import("/st/image_forge_avif.js");
    const ex = await mod.default();
    if (kind === "mt") await mod.initThreadPool(threads);
    const w = Math.round(Math.sqrt((mp * 1e6 * 4) / 3)), h = Math.round((w * 3) / 4);
    const rgba = pixels(w, h);
    const times = []; let outBytes = 0;
    for (let i = 0; i < runs + 1; i++) {
      const t0 = performance.now();
      const out = mod.encodeAvif(rgba, w, h, 80);
      const t = performance.now() - t0;
      outBytes = out.length;
      if (i > 0) times.push(t);
    }
    self.postMessage({ w, h, median: median(times), min: Math.min(...times), outBytes, heapMiB: ex.memory.buffer.byteLength / 1048576, isolated: crossOriginIsolated, cores: navigator.hardwareConcurrency });
  } catch (e) { self.postMessage({ error: String(e && e.message || e) }); }
};`;
const PAGE = `<!doctype html><meta charset="utf-8"><title>bench</title>
<script>
window.run = (kind, mp, runs, threads) => new Promise((resolve, reject) => {
  const w = new Worker("/worker.js", { type: "module" });
  w.onmessage = (e) => (e.data.error ? reject(new Error(e.data.error)) : resolve(e.data));
  w.onerror = (e) => reject(new Error("worker error " + e.message));
  w.postMessage({ kind, mp, runs, threads });
});
document.title = "ready";
</script>`;

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const headers = { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "same-origin" };
  if (url === "/" || url === "/index.html") return void res.writeHead(200, { ...headers, "content-type": "text/html" }).end(PAGE);
  if (url === "/worker.js") return void res.writeHead(200, { ...headers, "content-type": "text/javascript" }).end(WORKER);
  const m = /^\/(st|mt)\/(.+)$/.exec(url);
  const dir = m && (m[1] === "st" ? st : mt);
  const file = m && path.resolve(dir, m[2]);
  if (!file || !file.startsWith(dir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return void res.writeHead(404).end();
  res.writeHead(200, { ...headers, "content-type": file.endsWith(".wasm") ? "application/wasm" : "text/javascript" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "msedge" });
const rows = [];
try {
  const cases = [["st", 1], ...threadList.map((n) => ["mt", n])];
  for (const [kind, threads] of cases) {
    for (const mp of sizes) {
      const page = await browser.newPage();
      page.on("pageerror", (e) => console.error("pageerror", e.message));
      await page.goto(origin + "/");
      await page.waitForFunction(() => document.title === "ready");
      const r = await page.evaluate(([k, mp, runs, t]) => window.run(k, mp, runs, t), [kind, mp, runs, threads]);
      await page.close();
      rows.push({ kind, threads, mp, ...r });
      console.error(`${kind} x${threads} ${mp} MP: median ${r.median.toFixed(0)} ms (isolated ${r.isolated}, cores ${r.cores})`);
    }
  }
  console.log(`Browser: Microsoft Edge ${browser.version()}; runs per case ${runs} (plus one warm-up); ${new Date().toISOString().slice(0, 10)}\n`);
  console.log("| Package | Threads | Input | Median | Fastest | Output | wasm heap after |");
  console.log("|---|---|---|---|---|---|---|");
  for (const r of rows) console.log(`| ${r.kind === "mt" ? "threads" : "single"} | ${r.threads} | ${r.w}x${r.h} (${r.mp} MP) | ${r.median.toFixed(0)} ms | ${r.min.toFixed(0)} ms | ${(r.outBytes / 1024).toFixed(0)} KiB | ${r.heapMiB.toFixed(0)} MiB |`);
} finally {
  await browser.close();
  server.close();
}
