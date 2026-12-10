// Hand-written stub of the wasm-bindgen (web target) package so `tsc` passes without vendor/.
// Real types come from vendor/wasm/image_forge_wasm.d.ts once `pnpm forge:fetch` has run.
declare module "*/vendor/wasm/image_forge_wasm.js" {
  export interface Options {
    target: string;
    quality?: number;
    maxWidth?: number | null;
    maxHeight?: number | null;
    background?: [number, number, number];
    svgWidth?: number | null;
  }
  export interface FormatInfo {
    name: string;
    mime: string;
    extension: string;
    read: boolean;
    write: boolean;
  }
  export interface ProbeResult {
    format: string;
    width: number;
    height: number;
    animated: boolean;
  }
  export interface Prepared {
    width: number;
    height: number;
    rgba: Uint8Array;
  }
  export interface Inspection {
    format: "jpeg" | "png" | "webp";
    hasExif: boolean;
    hasGps: boolean;
    gps?: { lat: number; lon: number };
    camera?: string;
    takenAt?: string;
    software?: string;
    orientation?: number;
    hasXmp: boolean;
    hasIptc: boolean;
    hasIcc: boolean;
    c2pa: { present: boolean; bytes: number };
  }
  export interface TargetResult {
    bytes: Uint8Array;
    quality: number;
    reached: boolean;
  }
  export interface TileSpec {
    x: number;
    y: number;
    w: number;
    h: number;
    padL: number;
    padT: number;
    padR: number;
    padB: number;
  }
  export function applyMask(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, mask: Uint8Array, maskW: number, maskH: number, feather: number): Uint8Array;
  export function tilePlan(width: number, height: number, tile: number, overlap: number): TileSpec[];
  export class Stitcher {
    constructor(width: number, height: number, srcScale: number, dstScale: number);
    add(tileRgba: Uint8Array, tile: TileSpec): void;
    finish(): Uint8Array;
    free(): void;
  }
  export function prepareRgba(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, options: Options): Prepared;
  export function applyRecipePreview(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, recipe: unknown): Prepared;
  export function curveLut(recipe: unknown, n: number): Float32Array;
  export function inspect(bytes: Uint8Array): Inspection;
  export function stripMetadata(bytes: Uint8Array, keepIcc: boolean): Uint8Array;
  export function dhashRgba(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): string;
  export function convertToTarget(bytes: Uint8Array, options: Options, targetBytes: number): TargetResult;
  export function formats(): FormatInfo[];
  export function probe(bytes: Uint8Array): ProbeResult;
  export function convert(bytes: Uint8Array, options: Options): Uint8Array;
  export function prepare(bytes: Uint8Array, options: Options): Prepared;
  export function convertRgba(
    rgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    options: Options,
  ): Uint8Array;
  /** wasm-bindgen web-target init; accepts a URL/Request/BufferSource or `{ module_or_path }`. */
  export default function init(
    input?: unknown,
  ): Promise<unknown>;
}
