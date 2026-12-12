// Loading a pinned model: the parts and the manifest come from our own origin, every part and the joined file are
// checked against SHA-256 before anything is used, and verified parts are kept in Cache Storage under
// `models-<sha256 of the model>`. An entry is trusted only after a completion marker was written at the very end,
// so a cancelled, failed or tampered download never leaves a usable (or half-usable) entry behind.

export interface ManifestPart {
  file: string;
  sha256: string;
  bytes: number;
}
export interface Manifest {
  id: string;
  feature: string;
  sha256: string;
  bytes: number;
  license: string;
  parts: ManifestPart[];
}
export interface ModelDeps {
  /** Undefined where Cache Storage is unavailable (some private windows): the model is downloaded every time. */
  caches: CacheStorage | undefined;
  fetch: typeof fetch;
  digest: (bytes: Uint8Array) => Promise<string>;
}
export interface LoadOptions {
  /** `cached`: no part of this load has needed the network so far (`loaded` counts every byte read, wherever from). */
  onProgress?: (p: { loaded: number; total: number; cached: boolean }) => void;
  signal?: AbortSignal;
}

const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const PART_FILE = /^p\/[a-z0-9][a-z0-9._-]{0,127}$/;

export function parseManifest(text: string): Manifest {
  const bad = (why: string) => new Error(`manifest: ${why}`);
  let m: Manifest;
  try {
    m = JSON.parse(text) as Manifest;
  } catch {
    throw bad("not JSON");
  }
  if (typeof m !== "object" || m === null || typeof m.id !== "string" || !ID.test(m.id)) throw bad("bad id");
  if (typeof m.sha256 !== "string" || !HEX64.test(m.sha256)) throw bad("bad sha256");
  if (!Number.isInteger(m.bytes) || m.bytes <= 0) throw bad("bad bytes");
  if (!Array.isArray(m.parts) || m.parts.length === 0 || m.parts.length > 64) throw bad("bad parts");
  let sum = 0;
  for (const p of m.parts) {
    if (typeof p?.file !== "string" || !PART_FILE.test(p.file)) throw bad("part path");
    if (typeof p.sha256 !== "string" || !HEX64.test(p.sha256)) throw bad("part sha256");
    if (!Number.isInteger(p.bytes) || p.bytes <= 0) throw bad("part bytes");
    sum += p.bytes;
  }
  if (sum !== m.bytes) throw bad("part sizes do not add up");
  return { id: m.id, feature: String(m.feature ?? ""), sha256: m.sha256, bytes: m.bytes, license: String(m.license ?? ""), parts: m.parts.map((p) => ({ file: p.file, sha256: p.sha256, bytes: p.bytes })) };
}

/** The real dependencies of a page or worker. */
export function browserDeps(): ModelDeps {
  return {
    caches: typeof caches === "undefined" ? undefined : caches,
    fetch: (input, init) => fetch(input, init),
    digest: async (bytes) => {
      const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
      return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
    },
  };
}

const err = (code: "model_unavailable" | "model_corrupt" | "aborted" | "ai_assets_missing") => new Error(code);

/** A dev server answers an unknown path with the app's HTML page: that is not a model or a runtime file. */
export function isHtmlResponse(contentType: string | null): boolean {
  return contentType !== null && contentType.toLowerCase().includes("text/html");
}

/** Reads a response body in chunks (for progress). */
async function readAll(res: Response, onChunk: (n: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  if (!res.body) {
    const all = new Uint8Array(await res.arrayBuffer());
    onChunk(all.length);
    return all;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    if (signal?.aborted) {
      void reader.cancel();
      throw err("aborted");
    }
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
    onChunk(value.length);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

export async function loadModel(id: string, deps: ModelDeps, opts: LoadOptions = {}): Promise<ArrayBuffer> {
  if (!ID.test(id)) throw err("model_unavailable");
  const { signal } = opts;
  const base = `/models/${id}`;
  const aborted = () => signal?.aborted === true;

  // The manifest is revalidated on every load (it names the pinned version). The last good one is remembered, so a
  // model that was downloaded once keeps working offline.
  const manifestKey = `${base}/manifest.json`;
  const memory = async () => {
    try {
      return deps.caches ? await deps.caches.open("models-manifests") : undefined;
    } catch {
      return undefined;
    }
  };
  let manifest: Manifest;
  try {
    let text: string | undefined;
    try {
      const res = await deps.fetch(manifestKey, { cache: "no-cache", signal });
      if (!res.ok) throw err("model_unavailable");
      // an HTML page where JSON should be (a dev server without the built assets, a host's fallback page): not a manifest
      if (isHtmlResponse(res.headers.get("content-type"))) throw err("ai_assets_missing");
      text = await res.text();
    } catch (e) {
      if (aborted()) throw err("aborted");
      if (e instanceof Error && e.message === "model_unavailable") throw e; // the server answered: no fallback
      // the network is down, or it answered with a page that is not a manifest: a model downloaded before still works
      const remembered = await (await memory())?.match(manifestKey);
      if (!remembered) throw e instanceof Error && e.message === "ai_assets_missing" ? e : err("model_unavailable");
      text = await remembered.text();
    }
    manifest = parseManifest(text);
    if (manifest.id !== id) throw err("model_unavailable");
    await (await memory())?.put(manifestKey, new Response(text)).catch(() => undefined);
  } catch (e) {
    throw aborted() ? err("aborted") : e instanceof Error && (e.message === "model_unavailable" || e.message === "ai_assets_missing") ? e : err("model_unavailable");
  }

  const name = `models-${manifest.sha256}`;
  const marker = `${base}/.complete`;
  let cache: Cache | undefined;
  let trusted = false;
  if (deps.caches) {
    try {
      cache = await deps.caches.open(name);
      trusted = (await cache.match(marker)) !== undefined;
      if (!trusted) {
        // an entry without the marker is a cancelled or failed download: start again from nothing
        await deps.caches.delete(name);
        cache = await deps.caches.open(name);
      }
    } catch {
      cache = undefined; // Cache Storage refused: download without keeping anything
    }
  }
  const discard = async () => {
    if (deps.caches) await deps.caches.delete(name).catch(() => undefined);
  };

  const total = manifest.bytes;
  let loaded = 0;
  let fromCache = true;
  const report = () => opts.onProgress?.({ loaded, total, cached: fromCache });
  const joined = new Uint8Array(total);
  let at = 0;
  try {
    for (const part of manifest.parts) {
      if (aborted()) throw err("aborted");
      const url = `${base}/${part.file}`;
      let bytes: Uint8Array | undefined;
      if (trusted && cache) {
        const hit = await cache.match(url);
        if (hit) {
          const cached = new Uint8Array(await hit.arrayBuffer());
          if (cached.length === part.bytes && (await deps.digest(cached)) === part.sha256) {
            bytes = cached;
            loaded += cached.length;
            report();
          }
        }
      }
      if (!bytes) {
        fromCache = false;
        let res: Response;
        try {
          res = await deps.fetch(url, { signal });
        } catch {
          throw aborted() ? err("aborted") : err("model_unavailable");
        }
        if (!res.ok) throw err("model_unavailable");
        const before = loaded;
        try {
          bytes = await readAll(res, (n) => ((loaded += n), report()), signal);
        } catch (e) {
          throw aborted() ? err("aborted") : e instanceof Error && e.message === "aborted" ? e : err("model_unavailable");
        }
        if (bytes.length !== part.bytes || (await deps.digest(bytes)) !== part.sha256) {
          loaded = before;
          throw err("model_corrupt");
        }
        await cache?.put(url, new Response(bytes as unknown as BodyInit)).catch(() => undefined);
      }
      joined.set(bytes, at);
      at += bytes.length;
    }
    if ((await deps.digest(joined)) !== manifest.sha256) throw err("model_corrupt");
    await cache?.put(marker, new Response("ok")).catch(() => undefined);
  } catch (e) {
    // Throw away only what this call started, or an entry whose content turned out to be wrong. A cancel or a dead
    // network must never cost the user a model that was already downloaded and verified.
    if (!trusted || (e instanceof Error && e.message === "model_corrupt")) await discard();
    throw e;
  }
  return joined.buffer as ArrayBuffer;
}

/**
 * Asks the browser not to evict this site's storage (the downloaded models live there). Best effort: a browser may
 * refuse or ask the user, and a missing API is not an error. Nothing is asked when storage is already persistent.
 */
export async function requestPersistence(storage: StorageManager | undefined): Promise<void> {
  try {
    if (!storage || typeof storage.persist !== "function") return;
    if (typeof storage.persisted === "function" && (await storage.persisted())) return;
    await storage.persist();
  } catch {
    /* the browser said no: the model is simply downloaded again if it is ever evicted */
  }
}

/**
 * Deletes every model cache that never got its completion marker. A cancelled download ends by terminating the
 * worker, which cannot clean up after itself, so the page calls this afterwards: no cancelled or failed download
 * leaves anything behind (finished models and the remembered manifests stay).
 */
export async function purgeIncompleteModels(storage: CacheStorage | undefined): Promise<void> {
  if (!storage) return;
  try {
    for (const name of await storage.keys()) {
      if (!name.startsWith("models-") || name === "models-manifests") continue;
      const cache = await storage.open(name);
      const complete = (await cache.keys()).some((r) => new URL(r.url).pathname.endsWith("/.complete"));
      if (!complete) await storage.delete(name);
    }
  } catch {
    /* Cache Storage refused: nothing to clean */
  }
}
