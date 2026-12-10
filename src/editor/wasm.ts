import type { PreviewWasm } from "./cpuPreview";

let loaded: Promise<PreviewWasm> | null = null;

/** The wasm package for the CPU preview and the curve table, loaded when the editor first opens (not before). */
export function loadPreviewWasm(): Promise<PreviewWasm> {
  loaded ??= import("../../vendor/wasm/image_forge_wasm.js")
    .then(async (m) => {
      await m.default();
      return m as unknown as PreviewWasm;
    })
    .catch((e) => {
      loaded = null;
      throw e;
    });
  return loaded;
}
