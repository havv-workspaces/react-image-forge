import type { Page } from "@playwright/test";
import { writeGlb } from "../src/capture/glb";
import type { UploadFile } from "./fixtures";

export type Kind = "sharp" | "blurry" | "tiny";

/** A JPEG made in the page: fine random texture (sharp), the same blurred on purpose, or a small one. */
export async function photo(page: Page, name: string, kind: Kind): Promise<UploadFile> {
  const b64 = await page.evaluate(
    async ([kind]) => {
      const [w, h] = kind === "tiny" ? [200, 150] : [1200, 900];
      const sharp = document.createElement("canvas");
      sharp.width = w;
      sharp.height = h;
      const g = sharp.getContext("2d")!;
      g.fillStyle = "#808080";
      g.fillRect(0, 0, w, h);
      let seed = 4242;
      // Fine texture all over, like the grain of a real photo, so it is still detailed after being shrunk to 512 px.
      for (let i = 0; i < 9000; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        g.fillStyle = `hsl(${seed % 360} 60% ${15 + (seed >> 9) % 70}%)`;
        g.fillRect(seed % w, (seed >> 8) % h, 3 + (seed >> 4) % 4, 3 + (seed >> 6) % 4);
      }
      let out = sharp;
      if (kind === "blurry") {
        out = document.createElement("canvas");
        out.width = w;
        out.height = h;
        const o = out.getContext("2d")!;
        o.filter = "blur(24px)";
        o.drawImage(sharp, 0, 0);
      }
      const blob: Blob = await new Promise((r) => out.toBlob((x) => r(x!), "image/jpeg", 0.95));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (const c of buf) s += String.fromCharCode(c);
      return btoa(s);
    },
    [kind] as const,
  );
  return { name, mimeType: "image/jpeg", buffer: Buffer.from(b64, "base64") };
}

/** A small upright coloured box: no GPU model needed to look at it. */
export function boxGlb(): Buffer {
  const [x0, x1, y0, y1, z0, z1] = [-0.3, 0.3, 0, 0.8, -0.2, 0.2];
  const v = [x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1];
  const f = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 6, 2, 3, 7, 6, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3];
  const colors = v.map((_, i) => (i % 3 === 0 ? 0.8 : i % 3 === 1 ? 0.3 : 0.2));
  return Buffer.from(writeGlb({ positions: new Float32Array(v), indices: new Uint32Array(f), colors: new Float32Array(colors) }));
}
