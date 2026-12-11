// One-off generator (not part of the build): the big cat of each scene, shown above the steps of an empty area.
//   notebook, starry, terminal: the logo cat (public/brand/mun-logo.webp, cut out of its white page by a flood fill
//     from the border) drawn again in the scene's style by scripts/cat-styles.mjs, keeping the drawing's own lines;
//   workshop: the owner's robot drawing (art/cats/mun-robot.webp) with its lights turned to the workshop's orange.
// Writes public/brand/mun-cat-<scene>-384.webp (the header keeps the original mun-logo.webp). Needs Microsoft Edge
// (playwright channel `msedge`; nothing is downloaded). The result is committed: `node scripts/make-cat.mjs`.
// `--preview <dir>` writes one 512 px PNG per scene into <dir> instead, and nothing in public/.
import { chromium } from "playwright-core";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PAGE_CODE, STYLES } from "./cat-styles.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOGO = path.join(root, "public", "brand", "mun-logo.webp");
const ROBOT = path.join(root, "art", "cats", "mun-robot.webp");
const OUT = path.join(root, "public", "brand");

const args = process.argv.slice(2);
let previewDir = null;
if (args.includes("--preview")) {
  previewDir = args[args.indexOf("--preview") + 1];
  if (!previewDir || previewDir.startsWith("--")) {
    console.error("usage: node scripts/make-cat.mjs [--preview <dir>]");
    process.exit(2);
  }
}

const server = http.createServer((req, res) => {
  const file = req.url === "/robot" ? ROBOT : LOGO; // "/logo" and anything else: the logo
  res.writeHead(200, { "content-type": "image/webp", "access-control-allow-origin": "*" }).end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  await page.goto(origin + "/");
  await page.addScriptTag({ content: PAGE_CODE });
  const made = await page.evaluate(
    async ({ origin, styles }) => {
      const load = async (src) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = src;
        await img.decode();
        return img;
      };
      // the logo cat cut out of its white page: a flood fill from the border; the outline keeps the white fur
      const logo = await load(origin + "/logo");
      const M = 768;
      const c = document.createElement("canvas");
      c.width = c.height = M;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(logo, 0, 0, M, M);
      const im = g.getImageData(0, 0, M, M);
      const d = im.data;
      const seen = new Uint8Array(M * M);
      const stack = [0, M - 1, (M - 1) * M, M * M - 1];
      const white = (i) => d[i * 4] > 236 && d[i * 4 + 1] > 236 && d[i * 4 + 2] > 236;
      while (stack.length) {
        const i = stack.pop();
        if (seen[i] || !white(i)) continue;
        seen[i] = 1;
        const x = i % M, y = (i / M) | 0;
        if (x > 0) stack.push(i - 1);
        if (x < M - 1) stack.push(i + 1);
        if (y > 0) stack.push(i - M);
        if (y < M - 1) stack.push(i + M);
      }
      for (let i = 0; i < M * M; i++) if (seen[i]) d[i * 4 + 3] = 0;
      const a = new Uint8ClampedArray(M * M);
      for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
      for (let y = 1; y < M - 1; y++) for (let x = 1; x < M - 1; x++) { const i = y * M + x; if (a[i] && (!a[i - 1] || !a[i + 1] || !a[i - M] || !a[i + M])) d[i * 4 + 3] = 140; }
      g.putImageData(im, 0, 0);
      let x0 = M, y0 = M, x1 = 0, y1 = 0;
      for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) if (d[(y * M + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const side = Math.ceil(Math.max(x1 - x0, y1 - y0) * 1.06);
      const sx = Math.round((x0 + x1) / 2 - side / 2), sy = Math.round((y0 + y1) / 2 - side / 2);
      const square = (N) => {
        const o = document.createElement("canvas");
        o.width = o.height = N;
        const og = o.getContext("2d", { willReadFrequently: true });
        og.imageSmoothingQuality = "high";
        og.drawImage(c, sx, sy, side, side, 0, 0, N, N);
        return og.getImageData(0, 0, N, N).data;
      };
      const robot = await load(origin + "/robot");
      const out = {};
      for (const style of styles) {
        const art = style === "workshop" ? window.__robotCat(robot, 512) : window.__styleCat(square(512), 512, style);
        const o = document.createElement("canvas");
        o.width = o.height = 384;
        const og = o.getContext("2d");
        og.imageSmoothingQuality = "high";
        og.drawImage(art, 0, 0, 512, 512, 0, 0, 384, 384);
        out[style] = { webp: o.toDataURL("image/webp", 0.85).split(",")[1], png: art.toDataURL("image/png").split(",")[1] };
      }
      return out;
    },
    { origin, styles: STYLES },
  );
  for (const [style, { webp, png }] of Object.entries(made)) {
    if (previewDir) {
      fs.mkdirSync(previewDir, { recursive: true });
      fs.writeFileSync(path.join(previewDir, `${style}.png`), Buffer.from(png, "base64"));
      continue;
    }
    const bytes = Buffer.from(webp, "base64");
    fs.writeFileSync(path.join(OUT, `mun-cat-${style}-384.webp`), bytes);
    console.log(`mun-cat-${style}-384.webp`, bytes.length, "bytes");
  }
} finally {
  await browser.close();
  server.close();
}
