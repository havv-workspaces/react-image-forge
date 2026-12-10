import { outputSize } from "../editor/geometry";
import { sanitize, type Recipe } from "../editor/recipe";
import { choosePath } from "./route";
import { searchTarget } from "./target";
import type { ConvertNotice, ConvertOptions, ConvertResult, ErrorCode } from "./types";

/** Structural view of the wasm package (kept independent of the vendored .d.ts). */
export interface WasmOptions {
  target: string;
  quality?: number;
  maxWidth?: number;
  maxHeight?: number;
  svgWidth?: number;
  recipe?: Recipe;
}
export interface WasmApi {
  formats(): { name: string; mime: string; extension: string }[];
  probe(bytes: Uint8Array): { format: string; width: number; height: number; animated: boolean };
  convert(bytes: Uint8Array, options: WasmOptions): Uint8Array;
  prepare(bytes: Uint8Array, options: WasmOptions): { width: number; height: number; rgba: Uint8Array };
  convertRgba(rgba: Uint8Array, width: number, height: number, options: WasmOptions): Uint8Array;
  prepareRgba(rgba: Uint8Array, width: number, height: number, options: WasmOptions): { width: number; height: number; rgba: Uint8Array };
  convertToTarget(bytes: Uint8Array, options: WasmOptions, targetBytes: number): { bytes: Uint8Array; quality: number; reached: boolean };
}

interface BitmapLike {
  width: number;
  height: number;
  close(): void;
}
interface CanvasLike {
  getContext(kind: "2d"): {
    drawImage(b: BitmapLike, x: number, y: number): void;
    getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
  } | null;
}

/** Browser primitives injected so the router is testable under Node. */
export interface ProcessEnv {
  createImageBitmap(blob: Blob): Promise<BitmapLike>;
  OffscreenCanvas: new (w: number, h: number) => CanvasLike;
  ImageData: new (data: Uint8ClampedArray<ArrayBuffer>, w: number, h: number) => ImageData;
  detectLossyWebp(): Promise<boolean>;
  encodeWebpLossy(img: ImageData, quality: number): Promise<Blob | null>;
  /**
   * AVIF encoder of the separately loaded package; absent when the release has none (older releases: the main
   * package encodes AVIF itself). It loads on first use and throws `avif_unavailable` when it cannot.
   */
  encodeAvif?(rgba: Uint8Array, width: number, height: number, quality: number): Promise<Uint8Array>;
}

/** Largest AVIF output, same cap as core's `AVIF_MAX_ENCODE_PIXELS` (the encoder is slow). */
export const AVIF_MAX_PIXELS = 16_000_000n;

function fitBox(w: bigint, h: bigint, maxW: bigint, maxH: bigint): [bigint, bigint] {
  const mw = maxW > 0n ? maxW : 1n;
  const mh = maxH > 0n ? maxH : 1n;
  if (w <= mw && h <= mh) return [w, h];
  const w1 = w > 0n ? w : 1n;
  const h1 = h > 0n ? h : 1n;
  if (w1 * mh >= h1 * mw) {
    const nh = (h1 * mw + w1 / 2n) / w1;
    return [mw, nh < 1n ? 1n : nh > mh ? mh : nh];
  }
  const nw = (w1 * mh + h1 / 2n) / h1;
  return [nw < 1n ? 1n : nw > mw ? mw : nw, mh];
}

/** `avifFits` for the size left after the recipe's crop (rotation only swaps the sides, which `avifFits` allows for). */
function avifFitsEdited(width: number, height: number, opts: ConvertOptions): boolean {
  const c = opts.recipe ? outputSize(sanitize(opts.recipe), width, height) : { w: width, h: height };
  return avifFits(c.w, c.h, opts.maxWidth, opts.maxHeight);
}

/**
 * Whether an image of this size, after the resize box, is within the AVIF output cap. Mirrors core's pre-check
 * (EXIF orientation may swap the sides, so the smaller of both fits counts) so a huge image is refused before it
 * is decoded.
 */
export function avifFits(width: number, height: number, maxWidth?: number, maxHeight?: number): boolean {
  // BigInt throws on fractions, NaN and infinities: whole numbers only, anything unusable means "no box"
  const whole = (n: number | undefined, fallback: number): bigint => (n !== undefined && Number.isFinite(n) ? BigInt(Math.trunc(n)) : BigInt(fallback));
  const mw = whole(maxWidth, 0xffff_ffff);
  const mh = whole(maxHeight, 0xffff_ffff);
  const [w, h] = [whole(width, 0), whole(height, 0)];
  const [aw, ah] = fitBox(w, h, mw, mh);
  const [bw, bh] = fitBox(h, w, mw, mh);
  const area = aw * ah < bw * bh ? aw * ah : bw * bh;
  return area <= AVIF_MAX_PIXELS;
}

/** Same cap as core's `Limits::max_pixels`; applied to browser-decoded (AVIF) bitmaps before allocation. */
export const MAX_BROWSER_PIXELS = 50_000_000;

const WASM_CODES: ReadonlySet<string> = new Set([
  "too_large",
  "too_many_pixels",
  "unknown_format",
  "unsupported",
  "corrupt",
  "encode_failed",
  "bad_options",
  "avif_unavailable",
]);
const OOM_RE = /out of memory|WebAssembly\.Memory|^Aborted\(/i;

const BIG_INPUT_BYTES = 8 * 1024 * 1024;

/**
 * Maps anything thrown to an ErrorCode. Raw error text is never returned.
 * A failed Rust allocation surfaces as `WebAssembly.RuntimeError: unreachable`, a failed JS-side
 * `memory.grow` as `RangeError`. Both mean "out of memory" when the input was big (>= 8 MiB) or its
 * size is unknown (worker_oom); for small inputs they are an unexplained crash (worker_crashed).
 * Both codes show the same hint to the user.
 */
export function mapError(e: unknown, inputBytes?: number): ErrorCode {
  const big = inputBytes === undefined || inputBytes >= BIG_INPUT_BYTES;
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (WASM_CODES.has(msg)) return msg as ErrorCode;
  if (e instanceof RangeError) return big ? "worker_oom" : "worker_crashed";
  if (OOM_RE.test(msg)) return "worker_oom";
  if (typeof WebAssembly !== "undefined" && e instanceof WebAssembly.RuntimeError) {
    return big && msg.includes("unreachable") ? "worker_oom" : "worker_crashed";
  }
  return "corrupt";
}

/**
 * ISO BMFF `ftyp` box carrying an `avif`/`avis` brand as major or compatible brand
 * (files often use `mif1`/`miaf` as major). Core cannot read AVIF; the browser decodes it.
 */
export function isAvif(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 16) return false;
  const b = new Uint8Array(buf, 0, Math.min(buf.byteLength, 64));
  const tag = (o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (tag(4) !== "ftyp") return false;
  const size = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
  // size 0/1 (to-EOF / 64-bit) or oversized: scan conservatively within the first 64 bytes.
  const end = Math.min(size >= 16 && size <= 64 ? size : 64, b.length);
  if (tag(8) === "avif" || tag(8) === "avis") return true;
  for (let o = 16; o + 4 <= end; o += 4) {
    const t = tag(o);
    if (t === "avif" || t === "avis") return true;
  }
  return false;
}

function isJpeg(target: string): boolean {
  const t = target.toLowerCase();
  return t === "jpeg" || t === "jpg";
}

function isAvifTarget(target: string): boolean {
  return target.toLowerCase() === "avif";
}

function wasmOptions(o: ConvertOptions): WasmOptions {
  const out: WasmOptions = { target: o.target, quality: o.quality };
  if (o.maxWidth !== undefined) out.maxWidth = o.maxWidth;
  if (o.maxHeight !== undefined) out.maxHeight = o.maxHeight;
  if (o.svgWidth !== undefined) out.svgWidth = o.svgWidth;
  if (o.recipe !== undefined) out.recipe = o.recipe;
  return out;
}

function exactBuffer(u: Uint8Array): ArrayBuffer {
  if (u.byteOffset === 0 && u.byteLength === u.buffer.byteLength && u.buffer instanceof ArrayBuffer) return u.buffer;
  return u.slice().buffer as ArrayBuffer;
}

function describeTarget(wasm: WasmApi, target: string): { mime: string; extension: string } {
  const t = target.toLowerCase();
  const f = wasm.formats().find((x) => x.name === t || x.extension === t);
  return f ? { mime: f.mime, extension: f.extension } : { mime: "application/octet-stream", extension: t };
}

function ok(wasm: WasmApi, opts: ConvertOptions, bytes: ArrayBuffer, srcFormat: string, notice?: ConvertNotice): ConvertResult {
  const meta = describeTarget(wasm, opts.target);
  return notice ? { ok: true, bytes, ...meta, srcFormat, notice } : { ok: true, bytes, ...meta, srcFormat };
}

export async function processFile(
  wasm: WasmApi,
  file: ArrayBuffer,
  opts: ConvertOptions,
  env: ProcessEnv,
): Promise<ConvertResult> {
  const size = file.byteLength;
  try {
    return await run(wasm, file, opts, env);
  } catch (e) {
    return { ok: false, code: mapError(e, size) };
  }
}

async function run(wasm: WasmApi, file: ArrayBuffer, opts: ConvertOptions, env: ProcessEnv): Promise<ConvertResult> {
  const wo = wasmOptions(opts);

  if (isAvif(file)) {
    // choosePath("avif") === "browser_decode"
    const bitmap = await env.createImageBitmap(new Blob([file]));
    try {
      if (bitmap.width * bitmap.height > MAX_BROWSER_PIXELS) return { ok: false, code: "too_many_pixels" };
      // before the canvas read-back: a picture the AVIF encoder would refuse is not worth 4 bytes per pixel
      if (env.encodeAvif && isAvifTarget(opts.target) && !avifFitsEdited(bitmap.width, bitmap.height, opts)) {
        return { ok: false, code: "encode_failed" };
      }
      const ctx = new env.OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      if (!ctx) return { ok: false, code: "unsupported" };
      ctx.drawImage(bitmap, 0, 0);
      const d = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      const rgba = new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
      if (env.encodeAvif && isAvifTarget(opts.target)) {
        const p = wasm.prepareRgba(rgba, bitmap.width, bitmap.height, wo);
        const out = await env.encodeAvif(p.rgba, p.width, p.height, opts.quality);
        return ok(wasm, opts, exactBuffer(out), "avif");
      }
      if (opts.targetBytes !== undefined && isJpeg(opts.target)) {
        const t = await searchTarget(
          async (q) => wasm.convertRgba(rgba, bitmap.width, bitmap.height, { ...wo, quality: q }),
          (u) => u.byteLength,
          opts.targetBytes,
        );
        if (t) return ok(wasm, opts, exactBuffer(t.value), "avif", t.reached ? undefined : "target_unreachable");
      }
      const out = wasm.convertRgba(rgba, bitmap.width, bitmap.height, wo);
      return ok(wasm, opts, exactBuffer(out), "avif");
    } finally {
      bitmap.close();
    }
  }

  const bytes = new Uint8Array(file);
  const info = wasm.probe(bytes);
  let notice: ConvertNotice | undefined = info.animated ? "first_frame_only" : undefined;

  if (env.encodeAvif && isAvifTarget(opts.target)) {
    // header-only check first: a huge image must not be decoded just to be refused
    if (info.format !== "svg" && !avifFitsEdited(info.width, info.height, opts)) return { ok: false, code: "encode_failed" };
    const p = wasm.prepare(bytes, wo);
    const out = await env.encodeAvif(p.rgba, p.width, p.height, opts.quality);
    return ok(wasm, opts, exactBuffer(out), info.format, notice);
  }

  if (opts.targetBytes !== undefined && isJpeg(opts.target)) {
    const t = wasm.convertToTarget(bytes, wo, opts.targetBytes);
    return ok(wasm, opts, exactBuffer(t.bytes), info.format, t.reached ? notice : "target_unreachable");
  }

  const lossyPossible = opts.target === "webp" && (opts.quality < 100 || opts.targetBytes !== undefined) && (await env.detectLossyWebp());
  const path = choosePath(info.format, opts, lossyPossible);

  if (path === "webp_lossy") {
    const p = wasm.prepare(bytes, wo);
    const img = new env.ImageData(new Uint8ClampedArray(p.rgba.buffer as ArrayBuffer, p.rgba.byteOffset, p.rgba.byteLength), p.width, p.height);
    if (opts.targetBytes !== undefined) {
      const t = await searchTarget((q) => env.encodeWebpLossy(img, q), (b) => b.size, opts.targetBytes);
      if (t) {
        return {
          ok: true,
          bytes: await t.value.arrayBuffer(),
          mime: "image/webp",
          extension: "webp",
          srcFormat: info.format,
          ...(!t.reached ? { notice: "target_unreachable" as const } : notice ? { notice } : {}),
        };
      }
      notice = "webp_lossless_fallback";
      return ok(wasm, opts, exactBuffer(wasm.convert(bytes, wo)), info.format, notice);
    }
    const blob = await env.encodeWebpLossy(img, opts.quality);
    if (blob) {
      return { ok: true, bytes: await blob.arrayBuffer(), mime: "image/webp", extension: "webp", srcFormat: info.format, ...(notice ? { notice } : {}) };
    }
    notice = "webp_lossless_fallback";
  }

  return ok(wasm, opts, exactBuffer(wasm.convert(bytes, wo)), info.format, notice);
}
