// Paints the Van Gogh backgrounds (art/scenes.mjs) in Chromium and writes AVIF + WebP files and a manifest to
// public/backgrounds/. Run by hand (`pnpm art:paint`); the result is committed, so no build step and no user's
// machine ever runs the painter. Needs Microsoft Edge (playwright channel `msedge`, nothing is downloaded) and the
// AVIF encoder package in vendor/avif (`pnpm forge:fetch`). Each file must weigh at most 140 KB: the picture sits
// behind a veil, so detail is traded for size (smaller canvas first, then lower quality).
import { chromium } from "playwright-core";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SCENES, VARIANTS } from "../art/scenes.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(root, "public", "backgrounds");
const TMP = path.join(root, "public", ".backgrounds-new"); // written first, swapped in only when every file is done
const BUDGET = 140_000;
const TIERS = [[1600, 1000], [1280, 800], [1024, 640], [800, 500]];
const AVIF_QUALITY = [58, 48, 40, 32, 26, 20];
const WEBP_QUALITY = [0.62, 0.5, 0.4, 0.3, 0.2];

const avifDir = path.join(root, "vendor", "avif");
const avif = await import(pathToFileURL(path.join(avifDir, "image_forge_avif.js")).href);
avif.initSync({ module: fs.readFileSync(path.join(avifDir, "image_forge_avif_bg.wasm")) });

const PAGE = `<!doctype html><meta charset="utf-8"><title>paint</title><script type="module">
import { paintScene } from "/art/scenes.mjs";
const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
window.paint = (scene, variant, w, h) => { const c = new OffscreenCanvas(w, h); const g = c.getContext("2d", { willReadFrequently: true }); paintScene(g, scene, variant, w, h); window.__c = c; return { w, h }; };
window.rgba = () => { const c = window.__c; return b64(new Uint8Array(c.getContext("2d").getImageData(0, 0, c.width, c.height).data.buffer)); };
window.webp = async (q) => b64(new Uint8Array(await (await window.__c.convertToBlob({ type: "image/webp", quality: q })).arrayBuffer()));
document.title = "ready";
</script>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  if (url === "/") return void res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
  const file = path.resolve(root, "." + url);
  if (!file.startsWith(path.join(root, "art") + path.sep) || !file.endsWith(".mjs") || !fs.existsSync(file) || !fs.statSync(file).isFile()) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": "text/javascript" }).end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const sha8 = (b) => createHash("sha256").update(b).digest("hex").slice(0, 8);
const fromB64 = (s) => Buffer.from(s, "base64");

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
const manifest = {};
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("pageerror", e.message));
  await page.goto(origin + "/");
  await page.waitForFunction(() => document.title === "ready");
  for (const [theme, scene] of Object.entries(SCENES)) {
    manifest[theme] = [];
    for (let n = 1; n <= VARIANTS; n++) {
      // the first canvas size where BOTH formats fit the budget, so one width x height describes the pair
      let best = {};
      for (const [w, h] of TIERS) {
        await page.evaluate(([s, v, w, h]) => window.paint(s, v, w, h), [scene, n, w, h]);
        const rgba = fromB64(await page.evaluate(() => window.rgba()));
        const found = {};
        for (const q of AVIF_QUALITY) {
          const bytes = Buffer.from(avif.encodeAvif(new Uint8Array(rgba), w, h, q));
          if (bytes.length <= BUDGET) {
            found.avif = { bytes, w, h, q };
            break;
          }
        }
        for (const q of WEBP_QUALITY) {
          const bytes = fromB64(await page.evaluate((q) => window.webp(q), q));
          if (bytes.length <= BUDGET) {
            found.webp = { bytes, w, h, q };
            break;
          }
        }
        if (found.avif && found.webp) {
          best = found;
          break;
        }
      }
      if (!best.avif || !best.webp) throw new Error(`${theme}-${n}: no size/quality fits ${BUDGET} bytes`);
      const avifName = `${theme}-${n}.${sha8(best.avif.bytes)}.avif`;
      const webpName = `${theme}-${n}.${sha8(best.webp.bytes)}.webp`;
      fs.writeFileSync(path.join(TMP, avifName), best.avif.bytes);
      fs.writeFileSync(path.join(TMP, webpName), best.webp.bytes);
      // one aspect ratio (8:5) whatever the tier, so `cover` crops every file the same way
      manifest[theme].push({ n, avif: avifName, webp: webpName, bytes: { avif: best.avif.bytes.length, webp: best.webp.bytes.length }, width: best.avif.w, height: best.avif.h });
      console.error(`${theme}-${n}: avif ${best.avif.bytes.length} B (${best.avif.w}x${best.avif.h} q${best.avif.q}), webp ${best.webp.bytes.length} B (${best.webp.w}x${best.webp.h} q${best.webp.q})`);
    }
  }
  fs.writeFileSync(path.join(TMP, "backgrounds.json"), JSON.stringify(manifest, null, 2) + "\n");
  // every file and the manifest exist: now replace the committed set
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.renameSync(TMP, OUT);
} finally {
  fs.rmSync(TMP, { recursive: true, force: true }); // nothing is left behind after a failed run
  await browser.close();
  server.close();
}
