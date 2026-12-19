// Downloads the pinned on-device models (models.lock), checks size and SHA-256, and writes them to
// dist/models/<id>/ as parts of at most 24 MiB (a served file must stay under 25 MiB) plus a manifest and the
// licence text. Runs after `vite build` (which empties dist/). Nothing is written for a model that fails a check.
//
//   node scripts/fetch-models.mjs [--out dist/models] [--cache .cache/models]
//
// Downloads are cached by hash under .cache/models, so a second run (or CI with a cache) downloads nothing.
import { createHash } from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_PART_BYTES = 24 * 1024 * 1024;
const ALLOWED_LICENSES = new Set(["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause"]);
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const sha256 = (b) => createHash("sha256").update(b).digest("hex");

export function splitParts(bytes, max = MAX_PART_BYTES) {
  const parts = [];
  for (let at = 0; at < bytes.length; at += max) parts.push(bytes.subarray(at, Math.min(bytes.length, at + max)));
  return parts.length > 0 ? parts : [bytes];
}

export function parseModelsLock(text) {
  const lock = JSON.parse(text);
  if (lock.version !== 1 || !Array.isArray(lock.models)) throw new Error("models.lock: expected { version: 1, models: [...] }");
  const seen = new Set();
  for (const m of lock.models) {
    if (typeof m.id !== "string" || !ID.test(m.id)) throw new Error(`models.lock: bad id ${JSON.stringify(m.id)}`);
    if (seen.has(m.id)) throw new Error(`models.lock: duplicate id ${m.id}`);
    seen.add(m.id);
    if (typeof m.sha256 !== "string" || !HEX64.test(m.sha256)) throw new Error(`models.lock: ${m.id} needs a lowercase hex sha256`);
    if (!Number.isInteger(m.bytes) || m.bytes <= 0) throw new Error(`models.lock: ${m.id} needs a positive integer bytes`);
    if (typeof m.url !== "string" || !m.url.startsWith("https://")) throw new Error(`models.lock: ${m.id} url must be https`);
    if (!ALLOWED_LICENSES.has(m.license?.spdx)) throw new Error(`models.lock: ${m.id} licence ${m.license?.spdx} is not in the allow-list (${[...ALLOWED_LICENSES].join(", ")})`);
    if (typeof m.license.file !== "string" || m.license.file.includes("..")) throw new Error(`models.lock: ${m.id} licence file path`);
    if (m.requires !== undefined && m.requires !== "capture") throw new Error(`models.lock: ${m.id} requires must be "capture" when present`);
  }
  return lock;
}

/**
 * The models this build serves. A model with `requires: "capture"` belongs to 3D Capture (hundreds of MB) and is
 * only fetched when the build is made with VITE_CAPTURE=1, so the default deploy does not grow.
 */
export function selectModels(lock, env = process.env) {
  return lock.models.filter((m) => m.requires === undefined || (m.requires === "capture" && env.VITE_CAPTURE === "1"));
}

export function isUpToDate({ model, outDir }) {
  const dir = path.join(outDir, model.id);
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    if (manifest.sha256 !== model.sha256 || manifest.bytes !== model.bytes) return false;
    if (!fs.existsSync(path.join(dir, "LICENSE"))) return false;
    for (const p of manifest.parts) {
      const buf = fs.readFileSync(path.join(dir, p.file));
      if (buf.length !== p.bytes || sha256(buf) !== p.sha256) return false;
    }
    return manifest.parts.reduce((n, p) => n + p.bytes, 0) === model.bytes;
  } catch {
    return false;
  }
}

export function installModel({ model, bytes, outDir, licenseText }) {
  if (bytes.length !== model.bytes) throw new Error(`${model.id}: size ${bytes.length} bytes, pinned ${model.bytes}`);
  const actual = sha256(bytes);
  if (actual !== model.sha256) throw new Error(`${model.id}: SHA-256 ${actual} does not match the pinned ${model.sha256}`);
  const dir = path.join(outDir, model.id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "p"), { recursive: true });
  // parts are content-addressed (hash prefix in the name) under p/, so they can be cached forever; the manifest is not
  const parts = splitParts(bytes).map((part, i) => ({ file: `p/${model.id}.${model.sha256.slice(0, 8)}.part${i}`, sha256: sha256(part), bytes: part.length, data: part }));
  for (const p of parts) fs.writeFileSync(path.join(dir, p.file), p.data);
  fs.writeFileSync(path.join(dir, "LICENSE"), licenseText);
  const manifest = {
    id: model.id,
    feature: model.feature,
    sha256: model.sha256,
    bytes: model.bytes,
    license: model.license.spdx,
    parts: parts.map(({ file, sha256: h, bytes: n }) => ({ file, sha256: h, bytes: n })),
  };
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
}

/**
 * GET over https with redirects. Stops reading as soon as more than `limit` bytes arrive and gives up when the
 * connection is silent for `idleMs`, so a stalled CDN cannot hang a build until the job timeout.
 */
export function download(url, limit, { get = https.get, idleMs = 60_000, redirects = 6 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== "https:") return reject(new Error(`refusing non-https URL ${url}`));
    get(u, { headers: { "user-agent": "forge-model-fetch" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirects <= 0) return reject(new Error("too many redirects"));
        return resolve(download(new URL(res.headers.location, u).href, limit, { get, idleMs, redirects: redirects - 1 }));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`GET ${u.host}${u.pathname}: HTTP ${res.statusCode}`));
      }
      const chunks = [];
      let total = 0;
      res.setTimeout(idleMs, () => res.destroy(new Error(`download stalled: no data for ${idleMs} ms`)));
      res.on("data", (c) => {
        total += c.length;
        if (total > limit) {
          res.destroy(new Error(`download is larger than the pinned ${limit} bytes`));
          return;
        }
        chunks.push(c);
      });
      res.on("end", () => resolve(Buffer.concat(chunks)));
      res.on("error", reject);
    }).on("error", reject);
  });
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 ? process.argv[i + 1] : fallback;
  };
  const outDir = path.resolve(root, arg("out", "dist/models"));
  const cacheDir = path.resolve(root, arg("cache", ".cache/models"));
  if (process.env.SKIP_MODELS) {
    console.log("models: SKIP_MODELS is set; not fetching (the AI features need dist/models)");
    return;
  }
  const lock = parseModelsLock(fs.readFileSync(path.join(root, "models.lock"), "utf8"));
  fs.mkdirSync(cacheDir, { recursive: true });
  const chosen = selectModels(lock, process.env);
  const left = lock.models.length - chosen.length;
  if (left > 0) console.log(`models: ${left} model(s) for 3D Capture left out (build with VITE_CAPTURE=1 to include them)`);
  for (const model of chosen) {
    if (isUpToDate({ model, outDir })) {
      console.log(`models: ${model.id} is up to date`);
      continue;
    }
    const cached = path.join(cacheDir, model.sha256);
    let bytes = fs.existsSync(cached) ? fs.readFileSync(cached) : null;
    if (bytes && sha256(bytes) !== model.sha256) bytes = null; // a damaged cache entry is downloaded again
    const fromCache = bytes !== null;
    if (fromCache) {
      console.log(`models: ${model.id} from the cache`);
    } else {
      console.log(`models: downloading ${model.id} (${(model.bytes / 1048576).toFixed(1)} MiB)`);
      bytes = await download(model.url, model.bytes);
    }
    const licenseText = fs.readFileSync(path.join(root, model.license.file), "utf8");
    installModel({ model, bytes, outDir, licenseText }); // throws before writing anything when a check fails
    if (!fromCache) {
      // temp file + rename: a killed job leaves no half-written entry for the CI cache to save
      fs.writeFileSync(`${cached}.tmp`, bytes);
      fs.renameSync(`${cached}.tmp`, cached);
    }
    console.log(`models: ${model.id} installed`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`models: ${e.message}`);
    process.exit(1);
  });
}
