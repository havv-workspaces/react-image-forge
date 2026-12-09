// One-off generator (not part of the build): square icons from public/brand/mun-favicon.png.
//   node scripts/make-icons.mjs
// The face-focused square crop is drawn on a canvas in the locally installed Microsoft Edge (via playwright-core,
// already a dev dependency), so nothing is downloaded. Re-run only when the artwork changes, then commit the PNGs.
import { chromium } from "playwright-core";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const brand = resolve(root, "public", "brand");
const source = readFileSync(resolve(brand, "mun-favicon.png"));

// Square window of the 662 x 789 artwork that holds the face and the chest.
const CROP = { x: 0, y: 0, size: 662 };
const OUTPUTS = [
  { file: "icon-64.png", size: 64, background: null, scale: 1 },
  { file: "icon-192.png", size: 192, background: null, scale: 1 },
  { file: "icon-512.png", size: 512, background: null, scale: 1 },
  // iOS wants an opaque square and rounds the corners itself: navy background, artwork with a margin.
  { file: "apple-touch-icon.png", size: 180, background: "#0a1c36", scale: 0.86 },
];

const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  const results = await page.evaluate(
    async ({ dataUrl, crop, outputs }) => {
      const img = new Image();
      img.src = dataUrl;
      await img.decode();
      const out = {};
      for (const o of outputs) {
        const c = document.createElement("canvas");
        c.width = c.height = o.size;
        const g = c.getContext("2d");
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = "high";
        if (o.background) {
          g.fillStyle = o.background;
          g.fillRect(0, 0, o.size, o.size);
        }
        const d = o.size * o.scale;
        const off = (o.size - d) / 2;
        g.drawImage(img, crop.x, crop.y, crop.size, crop.size, off, off, d, d);
        out[o.file] = c.toDataURL("image/png");
      }
      return out;
    },
    { dataUrl: `data:image/png;base64,${source.toString("base64")}`, crop: CROP, outputs: OUTPUTS },
  );
  for (const [file, url] of Object.entries(results)) {
    const bytes = Buffer.from(url.split(",")[1], "base64");
    writeFileSync(resolve(brand, file), bytes);
    console.log(`${file}: ${bytes.length} bytes`);
  }
} finally {
  await browser.close();
}
