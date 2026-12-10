// Populate vendor/wasm and vendor/worker from forge.version ("local" or a release tag).
import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { buildPinText, parsePins, verifyPinned } from "./pins.mjs";
import { verifyAttestation } from "./attest.mjs";
import { selectAssets } from "./assets.mjs";
import { installAsset } from "./install-asset.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// FORGE_VERSION=local (or a tag) overrides the committed forge.version for one run, e.g. to try unreleased Rust work.
const version = process.env.FORGE_VERSION?.trim() || fs.readFileSync(path.join(root, "forge.version"), "utf8").trim();
const vendor = path.join(root, "vendor");
const REPO = "havv-workspaces/rust-image-forge";

function resetDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

const wasmOnly = process.argv.includes("--wasm-only");
// Releases from v0.2.0 on carry a build attestation; CI passes this flag (older tags have none).
const verifyProvenance = process.argv.includes("--verify-attestation");
if (verifyProvenance && (version === "local" || process.argv.includes("--pin"))) {
  // Nothing would be verified: say so instead of printing a success.
  console.error("forge:fetch: --verify-attestation needs a released forge.version (not `local`) and is not used with --pin");
  process.exit(2);
}

function fetchLocal() {
  const base = path.resolve(root, "../../../rust/apps/image-forge");
  const wasmSrc = path.join(base, "crates/wasm/pkg");
  const provSrc = path.join(base, "crates/provenance/pkg");
  const avifSrc = path.join(base, "crates/wasm-avif/pkg");
  const avifMtSrc = path.join(base, "crates/wasm-avif/pkg-mt");
  const buildSrc = path.join(base, "crates/worker/build");
  const migSrc = path.join(base, "migrations");
  const needed = wasmOnly ? [wasmSrc] : [wasmSrc, buildSrc, migSrc];
  const missing = needed.filter((p) => !fs.existsSync(p));
  if (missing.length > 0) {
    console.error("forge:fetch: Rust artifacts are not built yet. Missing:");
    for (const m of missing) console.error("  - " + m);
    process.exit(3);
  }
  resetDir(path.join(vendor, "wasm"));
  fs.cpSync(wasmSrc, path.join(vendor, "wasm"), { recursive: true });
  // optional: only built when working on Content Credentials; the app degrades to presence-only without it
  if (fs.existsSync(provSrc)) {
    resetDir(path.join(vendor, "provenance"));
    fs.cpSync(provSrc, path.join(vendor, "provenance"), { recursive: true });
  }
  // optional too: without it the main package must still contain the AVIF encoder (older builds)
  if (fs.existsSync(avifSrc)) {
    resetDir(path.join(vendor, "avif"));
    fs.cpSync(avifSrc, path.join(vendor, "avif"), { recursive: true });
  }
  // the threads build (nightly, see the Rust repo's docs/threads.md): optional, the single-thread package is the fallback
  // (a stale copy from an earlier build is removed, or the app would pair it with the fresh single-thread package)
  if (fs.existsSync(avifMtSrc)) {
    resetDir(path.join(vendor, "avif-mt"));
    fs.cpSync(avifMtSrc, path.join(vendor, "avif-mt"), { recursive: true });
  } else {
    fs.rmSync(path.join(vendor, "avif-mt"), { recursive: true, force: true });
  }
  if (wasmOnly) {
    console.log("forge:fetch: copied local wasm package into vendor/wasm (--wasm-only)");
    return;
  }
  resetDir(path.join(vendor, "worker"));
  fs.cpSync(buildSrc, path.join(vendor, "worker/build"), { recursive: true });
  fs.cpSync(migSrc, path.join(vendor, "worker/migrations"), { recursive: true });
  console.log("forge:fetch: copied local artifacts into vendor/ (wasm, worker)");
}

function get(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { "User-Agent": "react-image-forge-fetch" } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirects <= 0) return reject(new Error("too many redirects"));
          return resolve(get(new URL(res.headers.location, url).href, redirects - 1));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`GET ${url} -> HTTP ${res.statusCode}`));
        }
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      })
      .on("error", reject);
  });
}

// Minimal ustar reader: regular files only, rejects paths escaping the destination.
function extractTar(buf, dest) {
  const destAbs = path.resolve(dest);
  let off = 0;
  let longName = null;
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const str = (s, e) => h.toString("utf8", s, e).replace(/\0.*$/s, "");
    let name = str(0, 100);
    const size = parseInt(str(124, 136).trim() || "0", 8);
    const type = String.fromCharCode(h[156] || 48);
    const prefix = str(345, 500);
    if (prefix) name = prefix + "/" + name;
    off += 512;
    const data = buf.subarray(off, off + size);
    off += Math.ceil(size / 512) * 512;
    if (type === "L") {
      longName = data.toString("utf8").replace(/\0.*$/s, "");
      continue;
    }
    if (longName) {
      name = longName;
      longName = null;
    }
    if (type === "x" || type === "g") continue;
    if (type !== "0" && type !== "\0" && type !== "5") continue;
    const target = path.resolve(destAbs, name);
    if (target !== destAbs && !target.startsWith(destAbs + path.sep)) {
      throw new Error("unsafe path in archive: " + name);
    }
    if (type === "5") fs.mkdirSync(target, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
    }
  }
}

async function fetchRelease() {
  const tag = /^v/.test(version) ? version : `v${version}`;
  const base = `https://github.com/${REPO}/releases/download/${tag}`;
  const assetNames = ["wasm", "worker", "provenance", "avif", "avif-mt"].map((k) => `image-forge-${k}-${tag}.tgz`);
  const pinFile = path.join(root, "forge.sha256");

  if (process.argv.includes("--pin")) {
    // Owner step: review the printed hashes against the release, then commit forge.sha256.
    const sums = (await get(`${base}/SHA256SUMS`)).toString("utf8");
    // provenance (v0.2.0 and later) and avif (releases that split the encoder out) are pinned only when the release has them
    fs.writeFileSync(pinFile, buildPinText(sums, assetNames.filter((n) => /-(provenance|avif|avif-mt)-/.test(n) ? sums.includes(n) : true), tag));
    console.log(`forge:fetch: wrote forge.sha256 for ${tag}; review it, then commit`);
    return;
  }

  if (!fs.existsSync(pinFile)) throw new Error("forge.sha256 is missing; run `pnpm forge:fetch --pin` and commit it");
  const pins = parsePins(fs.readFileSync(pinFile, "utf8"));
  const selected = selectAssets(tag, pins, { wasmOnly });
  // a threads package left by an earlier fetch must not outlive the pin that no longer lists it
  if (!selected.some((a) => a.dir === "avif-mt")) fs.rmSync(path.join(vendor, "avif-mt"), { recursive: true, force: true });
  for (const { name, dir } of selected) {
    const dest = path.join(vendor, dir);
    const tgz = await get(`${base}/${name}`);
    installAsset({
      name,
      tgz,
      pins,
      dest,
      repo: REPO,
      provenance: verifyProvenance,
      verifyPinned,
      verifyAttestation,
      reset: resetDir,
      extract: (buf, to) => extractTar(zlib.gunzipSync(buf), to),
    });
    if (verifyProvenance) console.log(`forge:fetch: ${name} build attestation verified`);
    console.log(`forge:fetch: ${name} verified against forge.sha256 and extracted to ${path.relative(root, dest)}`);
  }
}

if (version === "local") fetchLocal();
else
  fetchRelease().catch((e) => {
    console.error("forge:fetch failed: " + e.message);
    process.exit(1);
  });
