// Which release tarballs belong in vendor/ and where they go. The browser packages are wasm (conversion) and
// provenance (Content Credentials, loaded on demand); the Worker bundle is the server side. provenance is optional
// because releases before v0.2.0 do not have it: it is used only when forge.sha256 pins it. avif (the AVIF encoder, loaded
// on first AVIF conversion) is optional for the same reason: releases that still carry the encoder inside wasm have none.
export function selectAssets(tag, pins, { wasmOnly }) {
  const all = [
    { name: `image-forge-wasm-${tag}.tgz`, dir: "wasm", required: true },
    { name: `image-forge-worker-${tag}.tgz`, dir: "worker", required: true, server: true },
    { name: `image-forge-provenance-${tag}.tgz`, dir: "provenance", required: false },
    { name: `image-forge-avif-${tag}.tgz`, dir: "avif", required: false },
    // the same encoder built for threads (v0.3.0 and later): used only on a cross-origin-isolated page with 3+ cores
    { name: `image-forge-avif-mt-${tag}.tgz`, dir: "avif-mt", required: false },
  ];
  const wanted = all.filter((a) => !(wasmOnly && a.server));
  const missing = wanted.filter((a) => a.required && !pins.has(a.name));
  if (missing.length > 0) throw new Error(`forge.sha256 does not pin ${missing.map((m) => m.name).join(", ")}`);
  return wanted.filter((a) => a.required || pins.has(a.name));
}
