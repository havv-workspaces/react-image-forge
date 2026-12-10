// Hand-written stub of the AVIF wasm package so `tsc` passes without vendor/avif (releases that keep the encoder in
// the main package do not have it). The real types come from vendor/avif/image_forge_avif.d.ts when present.
declare module "*/vendor/avif/image_forge_avif.js" {
  export function encodeAvif(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, quality: number): Uint8Array;
  export default function init(input?: unknown): Promise<unknown>;
}
