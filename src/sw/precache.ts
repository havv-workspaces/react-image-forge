import { createHash } from "node:crypto";

/** Files of `dist/` that are not worth (or must not be) in the offline cache. */
const EXCLUDED = new Set(["_headers", "sw.js", "brand/mun-favicon.png"]);

/** Large optional pieces: stored by the runtime cache the first time they are used, not at install (the Content
 *  Credentials verifier; the threads AVIF encoder, whose single-thread twin is precached for offline use). */
const ON_DEMAND_DIRS = /^(ort|models|backgrounds)\//; // self-hosted ONNX Runtime and the on-device models: tens of MiB, used only by the AI features
const OPTIONAL = /(^|\/)(image_forge_provenance[^/]*|provenance\.worker-[^/]*|image_forge_avif_mt[^/]*)$/;

/**
 * URL paths the service worker stores at install, from the relative file list of `dist/`.
 * The shell is stored under both `/` and `/index.html`.
 */
export function buildPrecacheList(distFiles: readonly string[]): string[] {
  const out = new Set<string>(["/", "/index.html"]);
  for (const raw of distFiles) {
    const file = raw.replaceAll("\\", "/").replace(/^\/+/, "");
    if (EXCLUDED.has(file) || file.endsWith(".map") || OPTIONAL.test(file) || ON_DEMAND_DIRS.test(file) || file === "api" || file.startsWith("api/")) continue;
    out.add(`/${file}`);
  }
  return [...out].sort();
}

/** Cache name for one build; `hash` is a short hex digest of the precached files. */
export function cacheName(hash: string): string {
  if (!/^[0-9a-f]{8,64}$/.test(hash)) throw new Error("cacheName: expected a hex hash of 8 to 64 characters");
  return `forge-${hash}`;
}

/** Short content hash of a build: every precached file plus the worker's own code, order independent. */
export function buildHash(items: readonly { name: string; bytes: Uint8Array }[]): string {
  const h = createHash("sha256");
  for (const { name, bytes } of [...items].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    h.update(name).update("\0").update(String(bytes.length)).update("\0").update(bytes);
  }
  return h.digest("hex").slice(0, 16);
}
