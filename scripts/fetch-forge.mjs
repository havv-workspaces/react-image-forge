// Populate vendor/wasm and vendor/worker from forge.version ("local" or a release tag).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import https from "node:https";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const version = fs.readFileSync(path.join(root, "forge.version"), "utf8").trim();
const vendor = path.join(root, "vendor");
const REPO = "havv-workspaces/image-forge";

function resetDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

const wasmOnly = process.argv.includes("--wasm-only");

function fetchLocal() {
  const base = path.resolve(root, "../../../rust/apps/image-forge");
  const wasmSrc = path.join(base, "crates/wasm/pkg");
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
      .get(url, { headers: { "User-Agent": "image-forge-web-fetch" } }, (res) => {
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
  const only = wasmOnly;
  const tag = /^v/.test(version) ? version : `v${version}`;
  const base = `https://github.com/${REPO}/releases/download/${tag}`;
  const sums = (await get(`${base}/SHA256SUMS`)).toString("utf8");
  const expected = new Map();
  for (const line of sums.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line.trim());
    if (m) expected.set(m[2], m[1].toLowerCase());
  }
  const assets = [
    [`image-forge-wasm-${tag}.tgz`, path.join(vendor, "wasm")],
    [`image-forge-worker-${tag}.tgz`, path.join(vendor, "worker")],
  ];
  for (const [name, dest] of only ? assets.slice(0, 1) : assets) {
    const want = expected.get(name);
    if (!want) throw new Error(`${name} not listed in SHA256SUMS of ${tag}`);
    const tgz = await get(`${base}/${name}`);
    const got = crypto.createHash("sha256").update(tgz).digest("hex");
    if (got !== want) throw new Error(`SHA-256 mismatch for ${name}`);
    resetDir(dest);
    extractTar(zlib.gunzipSync(tgz), dest);
    console.log(`forge:fetch: ${name} verified and extracted to ${path.relative(root, dest)}`);
  }
}

if (version === "local") fetchLocal();
else
  fetchRelease().catch((e) => {
    console.error("forge:fetch failed: " + e.message);
    process.exit(1);
  });
