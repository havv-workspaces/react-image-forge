// What the app calls on the wasm package (vendor/wasm). An older Release lacks the newest ones: this list lets
// `pnpm test` fail in seconds, naming the cause, instead of the AI end-to-end tests timing out one by one.
export const REQUIRED_WASM_EXPORTS = [
  "prepareRgba",
  "applyRecipePreview",
  "curveLut",
  "convertToTarget",
  "inspect",
  "stripMetadata",
  "dhashRgba",
  "convertRgba",
  "applyMask",
  "tilePlan",
  "Stitcher",
];

/** The names in `required` that the package's .d.ts does not export (a `//` comment line does not count). */
export function missingExports(dts, required) {
  const code = dts.replace(/^\s*\/\/.*$/gm, "");
  return required.filter((name) => !new RegExp(`export\\s+(?:declare\\s+)?(?:function|class|const|let|var)\\s+${name}\\b`).test(code));
}
