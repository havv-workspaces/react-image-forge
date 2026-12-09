// Test helpers. Every image is generated at test time (canvas in the page, or a tiny encoder in Node);
// no binary fixtures are committed.
import { deflateSync } from "node:zlib";
import { expect, type Download, type Page } from "@playwright/test";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export interface UploadFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

export const MIME = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml" } as const;

/** Draw a gradient with a white box and return the encoded bytes (browser encoder via canvas.toBlob). */
export async function makeImage(page: Page, type: "image/png" | "image/jpeg" | "image/webp", w = 320, h = 240): Promise<Buffer> {
  const b64 = await page.evaluate(
    async ([type, w, h]) => {
      const c = document.createElement("canvas");
      c.width = w as number;
      c.height = h as number;
      const g = c.getContext("2d")!;
      const grad = g.createLinearGradient(0, 0, c.width, c.height);
      grad.addColorStop(0, "#0ea5e9");
      grad.addColorStop(1, "#f97316");
      g.fillStyle = grad;
      g.fillRect(0, 0, c.width, c.height);
      // Some noise so quality settings change the size noticeably.
      let seed = 12345;
      for (let i = 0; i < 400; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        g.fillStyle = `hsl(${seed % 360} 80% 50%)`;
        g.fillRect(seed % c.width, (seed >> 8) % c.height, 12, 12);
      }
      const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), type as string, 0.92));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (const b of buf) s += String.fromCharCode(b);
      return btoa(s);
    },
    [type, w, h] as const,
  );
  return Buffer.from(b64, "base64");
}

export const pngFile = (name: string, buffer: Buffer): UploadFile => ({ name, mimeType: MIME.png, buffer });

export function randomBytes(n = 2048): Buffer {
  const b = Buffer.alloc(n);
  for (let i = 0; i < n; i++) b[i] = (i * 7919 + 13) & 0xff;
  return b;
}

export const truncate = (buf: Buffer, n = 200): Buffer => buf.subarray(0, n);

export const SAFE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="64" height="48" fill="#06c"/><circle cx="32" cy="24" r="16" fill="#fc0"/></svg>';
/** Tiny source, absurd output height once rasterised at the default width. */
export const HOSTILE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="40000000"><rect width="1" height="40000000" fill="red"/></svg>';

/**
 * A 4x4, two-frame animated GIF (two colours, looping). LZW is written in the simplest legal form:
 * a clear code before every pair of pixels keeps the code width at 3 bits, so no real compression
 * (and no dictionary logic) is needed.
 */
export function animatedGif(): Buffer {
  const out: number[] = [];
  const u16 = (n: number) => out.push(n & 0xff, (n >> 8) & 0xff);
  out.push(...Buffer.from("GIF89a"));
  u16(4);
  u16(4);
  out.push(0x80 | 0x00, 0, 0); // global colour table, 2 entries
  out.push(255, 0, 0, 0, 0, 255); // red, blue
  out.push(0x21, 0xff, 0x0b, ...Buffer.from("NETSCAPE2.0"), 3, 1, 0, 0, 0); // loop forever
  const frame = (colour: number) => {
    out.push(0x21, 0xf9, 4, 0x00, 10, 0, 0, 0); // graphic control, 100 ms
    out.push(0x2c);
    u16(0);
    u16(0);
    u16(4);
    u16(4);
    out.push(0);
    out.push(2); // LZW minimum code size
    const bits: number[] = [];
    const put = (code: number) => {
      for (let i = 0; i < 3; i++) bits.push((code >> i) & 1);
    };
    for (let i = 0; i < 16; i += 2) {
      put(4); // clear
      put(colour);
      put(colour);
    }
    put(5); // end of information
    const bytes: number[] = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8 && i + j < bits.length; j++) v |= bits[i + j]! << j;
      bytes.push(v);
    }
    for (let i = 0; i < bytes.length; i += 255) {
      const chunk = bytes.slice(i, i + 255);
      out.push(chunk.length, ...chunk);
    }
    out.push(0);
  };
  frame(0);
  frame(1);
  out.push(0x3b);
  return Buffer.from(out);
}

// Console messages and page errors per page; printed by the afterEach hook in convert.spec.ts only when a test fails.
export const pageLog = new WeakMap<Page, string[]>();

export async function gotoApp(page: Page): Promise<void> {
  const log: string[] = [];
  pageLog.set(page, log);
  page.on("console", (m) => { if (log.length < 60 && m.type() !== "debug") log.push(`console.${m.type()}: ${m.text().slice(0, 300)}`); });
  page.on("pageerror", (e) => { if (log.length < 60) log.push(`pageerror: ${String(e).slice(0, 300)}`); });
  page.on("worker", (w) => { if (log.length < 60) log.push(`worker started: ${w.url().slice(-60)}`); });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

export const fileInput = (page: Page) => page.locator('input[type="file"]');
export const rows = (page: Page) => page.locator("ul.rows > li");

export async function uploadFiles(page: Page, files: UploadFile | UploadFile[]): Promise<void> {
  await fileInput(page).setInputFiles(files);
}

/**
 * Add a File of the given size created inside the page. Playwright caps in-memory upload payloads
 * at 50 MB, so a 51 MB file cannot go through setInputFiles; the zero-filled bytes live only in the page.
 */
export async function uploadHugeFile(page: Page, name: string, mb: number): Promise<void> {
  await page.evaluate(
    ([name, mb]) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array((mb as number) * 1024 * 1024)], name as string, { type: "image/png" }));
      const el = document.querySelector<HTMLInputElement>('input[type="file"]')!;
      el.files = dt.files;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    [name, mb] as const,
  );
}

/** Wait until exactly `n` rows exist and every one is done or failed. */
export async function waitSettled(page: Page, n: number, timeout = 60_000): Promise<void> {
  await expect(rows(page)).toHaveCount(n, { timeout });
  await expect(page.locator('ul.rows > li[data-status="done"], ul.rows > li[data-status="error"]')).toHaveCount(n, { timeout });
}

export const countStatus = (page: Page, s: "done" | "error" | "queued" | "working") => page.locator(`ul.rows > li[data-status="${s}"]`).count();

export async function setTarget(page: Page, target: string): Promise<void> {
  await page.getByLabel("Convert all to").selectOption(target);
}

export async function clearAll(page: Page): Promise<void> {
  // noWaitAfter: after Firefox saves a .webp/.avif and opens it in a tab, the download navigation of this page
  // never completes, and a normal click would wait for it ("scheduled navigations") until the test times out.
  await page.getByRole("button", { name: /Clear all|Xóa tất cả/ }).click({ noWaitAfter: true });
}

export async function setQuality(page: Page, q: number): Promise<void> {
  await page.locator('input[type="range"]').fill(String(q));
}

export type Downloaded = {
  name: string;
  bytes: Buffer;
  /** Set when Firefox saved the file and then opened it in a tab (it does this for .webp and .avif, with no `download` event). */
  shownInTab?: { contentType: string };
};

/**
 * Clicks the row's download button and returns the saved file. For .webp and .avif Firefox saves the file and then
 * opens the saved copy in a new tab, and Playwright reports no `download` event (observed on CI: one extra tab whose
 * URL is a file: path in the test output directory). That outcome is accepted too: the bytes are read from that
 * saved file and the tab's document type is reported. The name is taken from the button label in that case.
 */
export async function downloadRow(page: Page, index: number): Promise<Downloaded> {
  const row = rows(page).nth(index);
  const button = row.getByRole("button", { name: /^Download / });
  const label = (await button.getAttribute("aria-label")) ?? "";
  const downloadP = page.waitForEvent("download", { timeout: 15_000 }).catch(() => null);
  const popupP = page.context().waitForEvent("page", { timeout: 15_000 }).catch(() => null);
  await button.click({ noWaitAfter: true, timeout: 15_000 });
  const winner = await new Promise<{ dl?: Download; popup?: Page } | null>((resolve) => {
    let pending = 2;
    const settle = (v: { dl?: Download; popup?: Page } | null) => {
      if (v) resolve(v);
      else if (--pending === 0) resolve(null);
    };
    void downloadP.then((dl) => settle(dl && { dl }));
    void popupP.then((popup) => settle(popup && { popup }));
  });
  if (winner?.dl) return readDownload(winner.dl);
  if (winner?.popup) {
    const popup = winner.popup;
    try {
      await popup.waitForURL(/^file:/, { timeout: 5_000 }).catch(() => {
        throw new Error(`a new tab opened but not on the saved file (url=${popup.url().slice(0, 80)}, closed=${popup.isClosed()}, tabs=${page.context().pages().length})`);
      });
      const contentType = await popup.evaluate(() => document.contentType);
      const bytes = fs.readFileSync(fileURLToPath(popup.url()));
      return { name: label.replace(/^Download /, ""), bytes, shownInTab: { contentType } };
    } finally {
      await popup.close().catch(() => undefined);
      // The app tab lost focus when the saved file opened; a background tab does not run animation frames,
      // so the next click would wait forever for the element to be "stable".
      await page.bringToFront();
    }
  }
  // Make CI failures self-explanatory: no screenshot or trace is needed to see what the row looked like.
  const info = await row
    .evaluate((el) => ({ status: el.getAttribute("data-status"), text: (el.textContent ?? "").trim().slice(0, 200), buttons: [...el.querySelectorAll("button")].map((b) => b.getAttribute("aria-label")) }))
    .catch(() => null);
  throw new Error(`neither a download nor a new tab appeared; row=${JSON.stringify(info)}`);
}

export async function readDownload(dl: Download): Promise<{ name: string; bytes: Buffer }> {
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
}

/** Records the byte length of every ArrayBuffer handed to any Worker (the conversion jobs). */
export async function trackWorkerMessages(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __workerBytes: number[] };
    w.__workerBytes = [];
    const orig = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, msg: unknown, ...rest: unknown[]) {
      const f = (msg as { file?: ArrayBuffer } | null)?.file;
      if (f instanceof ArrayBuffer) w.__workerBytes.push(f.byteLength);
      return (orig as (...a: unknown[]) => void).call(this, msg, ...rest);
    } as typeof Worker.prototype.postMessage;
  });
}
export const workerBytes = (page: Page) => page.evaluate(() => (window as unknown as { __workerBytes: number[] }).__workerBytes);

export const magic = {
  png: (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
  jpeg: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  webp: (b: Buffer) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP",
  avif: (b: Buffer) => b.subarray(4, 8).toString() === "ftyp" && /avif|avis/.test(b.subarray(8, 32).toString("latin1")),
};

/** A valid RGB PNG of about w*h*3 bytes (stored deflate blocks, so it does not compress): for "large file" tests. */
export function bigPng(w: number, h: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let x = 0xffffffff;
    for (const b of buf) x = crcTable[(x ^ b) & 255]! ^ (x >>> 8);
    return (x ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  let seed = 7;
  for (let i = 0; i < raw.length; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    raw[i] = i % (w * 3 + 1) === 0 ? 0 : seed >> 16;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 0 })), chunk("IEND", Buffer.alloc(0))]);
}

/** Little-endian TIFF with Make, Model, Orientation and a GPS position (as an EXIF block would carry it). */
export function exifTiff(opts: { make: string; model: string; orientation: number; lat: [number, number, number]; lon: [number, number, number] }): Buffer {
  type Entry = { tag: number; type: number; count: number; data: Buffer };
  const ascii = (tag: number, s: string): Entry => ({ tag, type: 2, count: s.length + 1, data: Buffer.from(s + "\0") });
  const rationals = (tag: number, v: [number, number, number]): Entry => {
    const b = Buffer.alloc(24);
    v.forEach((n, i) => {
      b.writeUInt32LE(n, i * 8);
      b.writeUInt32LE(1, i * 8 + 4);
    });
    return { tag, type: 5, count: 3, data: b };
  };
  const u16 = (tag: number, n: number): Entry => ({ tag, type: 3, count: 1, data: Buffer.from([n & 255, n >> 8, 0, 0]) });
  const ifd0: Entry[] = [ascii(0x010f, opts.make), ascii(0x0110, opts.model), u16(0x0112, opts.orientation), { tag: 0x8825, type: 4, count: 1, data: Buffer.alloc(4) }];
  const gps: Entry[] = [ascii(0x0001, "N"), rationals(0x0002, opts.lat), ascii(0x0003, "E"), rationals(0x0004, opts.lon)];
  const size = (n: number) => 2 + n * 12 + 4;
  const gpsAt = 8 + size(ifd0.length);
  ifd0[3]!.data.writeUInt32LE(gpsAt, 0);
  const dataAt = gpsAt + size(gps.length);
  const extra: Buffer[] = [];
  const write = (entries: Entry[]) => {
    const out: Buffer[] = [Buffer.from([entries.length & 255, entries.length >> 8])];
    for (const e of entries) {
      const h = Buffer.alloc(12);
      h.writeUInt16LE(e.tag, 0);
      h.writeUInt16LE(e.type, 2);
      h.writeUInt32LE(e.count, 4);
      if (e.data.length <= 4) e.data.copy(h, 8);
      else {
        h.writeUInt32LE(dataAt + extra.reduce((n, b) => n + b.length, 0), 8);
        extra.push(e.data.length % 2 ? Buffer.concat([e.data, Buffer.alloc(1)]) : e.data);
      }
      out.push(h);
    }
    out.push(Buffer.alloc(4));
    return Buffer.concat(out);
  };
  const a = write(ifd0);
  const b = write(gps);
  return Buffer.concat([Buffer.from([0x49, 0x49, 42, 0, 8, 0, 0, 0]), a, b, ...extra]);
}

/** The JPEG with an APP1 EXIF segment inserted right after SOI. */
export function withExif(jpeg: Buffer, tiff: Buffer): Buffer {
  const payload = Buffer.concat([Buffer.from("Exif\0\0"), tiff]);
  const seg = Buffer.concat([Buffer.from([0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 255]), payload]);
  return Buffer.concat([jpeg.subarray(0, 2), seg, jpeg.subarray(2)]);
}
