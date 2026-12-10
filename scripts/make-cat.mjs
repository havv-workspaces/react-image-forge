// One-off generator (not part of the build): cuts the cat out of public/brand/mun-logo.webp (a flood fill from the
// border removes the white page, the outline keeps the white fur), crops to the cat, and writes two square WebP images
// with an alpha channel: mun-cat-128.webp (header) and mun-cat-384.webp (empty areas). Needs Microsoft Edge (playwright
// channel `msedge`; nothing is downloaded). The result is committed; run `node scripts/make-cat.mjs`.
import { chromium } from "playwright-core";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(root, "public", "brand", "mun-logo.webp");
const OUT = path.join(root, "public", "brand");

const server = http.createServer((_q, r) => {
  r.writeHead(200, { "content-type": "image/webp", "access-control-allow-origin": "*" }).end(fs.readFileSync(SRC));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/`);
  const made = await page.evaluate(async (port) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = `http://127.0.0.1:${port}/`;
    await img.decode();
    const N = 768;
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, N, N);
    const im = g.getImageData(0, 0, N, N);
    const d = im.data;
    const seen = new Uint8Array(N * N);
    const stack = [0, N - 1, (N - 1) * N, N * N - 1];
    const white = (i) => d[i * 4] > 236 && d[i * 4 + 1] > 236 && d[i * 4 + 2] > 236;
    while (stack.length) {
      const i = stack.pop();
      if (seen[i] || !white(i)) continue;
      seen[i] = 1;
      const x = i % N, y = (i / N) | 0;
      if (x > 0) stack.push(i - 1);
      if (x < N - 1) stack.push(i + 1);
      if (y > 0) stack.push(i - N);
      if (y < N - 1) stack.push(i + N);
    }
    for (let i = 0; i < N * N; i++) if (seen[i]) d[i * 4 + 3] = 0;
    // soften the cut edge by one pixel
    const a = new Uint8ClampedArray(N * N);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const i = y * N + x; if (a[i] && (!a[i - 1] || !a[i + 1] || !a[i - N] || !a[i + N])) d[i * 4 + 3] = 140; }
    g.putImageData(im, 0, 0);
    // bounding box of what is left, as a square with a little air
    let x0 = N, y0 = N, x1 = 0, y1 = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (d[(y * N + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const side = Math.ceil(Math.max(x1 - x0, y1 - y0) * 1.06);
    const sx = Math.round((x0 + x1) / 2 - side / 2), sy = Math.round((y0 + y1) / 2 - side / 2);
    const out = {};
    for (const [name, size, q] of [["mun-cat-128", 128, 0.82], ["mun-cat-384", 384, 0.8]]) {
      const o = document.createElement("canvas");
      o.width = o.height = size;
      const og = o.getContext("2d");
      og.imageSmoothingQuality = "high";
      og.drawImage(c, sx, sy, side, side, 0, 0, size, size);
      out[name] = o.toDataURL("image/webp", q).split(",")[1];
    }
    return out;
  }, port);
  for (const [name, b64] of Object.entries(made)) {
    const bytes = Buffer.from(b64, "base64");
    fs.writeFileSync(path.join(OUT, name + ".webp"), bytes);
    console.log(name, bytes.length, "bytes");
  }
} finally {
  await browser.close();
  server.close();
}
