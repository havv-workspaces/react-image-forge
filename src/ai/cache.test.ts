import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { isHtmlResponse, loadModel, parseManifest, purgeIncompleteModels, requestPersistence, type Manifest, type ModelDeps } from "./cache";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const bytesOf = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + seed) & 255);

/** In-memory Cache Storage with the few methods the loader uses. */
class FakeCaches {
  store = new Map<string, Map<string, Uint8Array>>();
  async open(name: string) {
    const entries = this.store.get(name) ?? new Map<string, Uint8Array>();
    this.store.set(name, entries);
    return {
      keys: async () => [...entries.keys()].map((url) => new Request("https://forge.test" + url)),
      match: async (url: string) => (entries.has(url) ? new Response(entries.get(url)! as BodyInit) : undefined),
      put: async (url: string, res: Response) => void entries.set(url, new Uint8Array(await res.arrayBuffer())),
    };
  }
  async delete(name: string) {
    return this.store.delete(name);
  }
  async has(name: string) {
    return this.store.has(name);
  }
  async keys() {
    return [...this.store.keys()];
  }
}

const parts = [bytesOf(1000, 1), bytesOf(1000, 2), bytesOf(300, 3)];
const whole = new Uint8Array(parts.flatMap((p) => [...p]));
const manifest: Manifest = {
  id: "m1",
  feature: "test",
  sha256: sha(whole),
  bytes: whole.length,
  license: "MIT",
  parts: parts.map((p, i) => ({ file: `p/m1.${sha(whole).slice(0, 8)}.part${i}`, sha256: sha(p), bytes: p.length })),
};

let caches: FakeCaches;
let net: Map<string, Uint8Array>;
let requests: string[];
function deps(overrides: Partial<ModelDeps> = {}): ModelDeps {
  return {
    caches: caches as unknown as CacheStorage,
    fetch: (async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      if (url.endsWith("manifest.json")) return new Response(JSON.stringify(manifest));
      const body = net.get(url);
      return body ? new Response(body as BodyInit) : new Response("nope", { status: 404 });
    }) as typeof fetch,
    digest: async (b) => sha(b),
    ...overrides,
  };
}
beforeEach(() => {
  caches = new FakeCaches();
  requests = [];
  net = new Map(manifest.parts.map((p, i) => [`/models/m1/${p.file}`, parts[i]!]));
});

describe("parseManifest", () => {
  it("accepts a well-formed manifest", () => {
    expect(parseManifest(JSON.stringify(manifest))).toEqual(manifest);
  });
  it("rejects bad ids, part paths that leave the model directory, bad hashes and sizes that do not add up", () => {
    const bad = (patch: Partial<Manifest> | { parts: unknown }) => () => parseManifest(JSON.stringify({ ...manifest, ...patch }));
    expect(bad({ id: "../x" })).toThrow(/manifest/i);
    expect(bad({ parts: [{ file: "../../etc/passwd", sha256: "a".repeat(64), bytes: 5 }], bytes: 5 })).toThrow(/manifest/i);
    expect(bad({ parts: [{ file: "http://evil.example/x", sha256: "a".repeat(64), bytes: 5 }], bytes: 5 })).toThrow(/manifest/i);
    expect(bad({ sha256: "xyz" })).toThrow(/manifest/i);
    expect(bad({ bytes: manifest.bytes + 1 })).toThrow(/manifest/i);
    expect(() => parseManifest("not json")).toThrow(/manifest/i);
  });
});

describe("loadModel", () => {
  it("downloads the parts, verifies them and the whole file, and returns the bytes", async () => {
    const onProgress = vi.fn();
    const out = await loadModel("m1", deps(), { onProgress });
    expect(new Uint8Array(out)).toEqual(whole);
    expect(onProgress).toHaveBeenLastCalledWith({ loaded: whole.length, total: whole.length, cached: false });
    expect(await caches.has(`models-${manifest.sha256}`)).toBe(true);
  });

  it("the second load needs no part from the network (only the manifest is revalidated)", async () => {
    await loadModel("m1", deps());
    requests = [];
    const out = await loadModel("m1", deps());
    expect(new Uint8Array(out)).toEqual(whole);
    expect(requests).toEqual(["/models/m1/manifest.json"]);
  });

  it("progress says where the bytes come from: the network the first time, the saved copy afterwards", async () => {
    await loadModel("m1", deps());
    const again = vi.fn();
    await loadModel("m1", deps(), { onProgress: again });
    expect(again).toHaveBeenCalled();
    for (const [p] of again.mock.calls) expect(p.cached).toBe(true);
    expect(again).toHaveBeenLastCalledWith({ loaded: whole.length, total: whole.length, cached: true });
  });

  it("a saved part that no longer verifies is fetched again and the progress says so", async () => {
    await loadModel("m1", deps());
    (await caches.open(`models-${manifest.sha256}`)).put(`/models/m1/${manifest.parts[1]!.file}`, new Response(bytesOf(1000, 77) as BodyInit));
    const onProgress = vi.fn();
    await loadModel("m1", deps(), { onProgress });
    expect(onProgress).toHaveBeenLastCalledWith({ loaded: whole.length, total: whole.length, cached: false });
  });

  it("a tampered part is refused and the cache entry deleted", async () => {
    const evil = bytesOf(1000, 99);
    net.set(`/models/m1/${manifest.parts[1]!.file}`, evil);
    await expect(loadModel("m1", deps())).rejects.toThrow("model_corrupt");
    expect(await caches.has(`models-${manifest.sha256}`)).toBe(false);
  });

  it("a part that verifies alone but joins into a different whole is refused too", async () => {
    // manifest claims a whole hash that the honest parts do not produce
    const lying = { ...manifest, sha256: "0".repeat(64) };
    const d = deps({ fetch: (async (input: RequestInfo | URL) => (String(input).endsWith("manifest.json") ? new Response(JSON.stringify(lying)) : new Response(net.get(String(input)) as BodyInit))) as typeof fetch });
    await expect(loadModel("m1", d)).rejects.toThrow("model_corrupt");
    expect(await caches.has(`models-${"0".repeat(64)}`)).toBe(false);
  });

  it("a damaged cached part is dropped and fetched again", async () => {
    await loadModel("m1", deps());
    const entries = caches.store.get(`models-${manifest.sha256}`)!;
    entries.set(`/models/m1/${manifest.parts[0]!.file}`, bytesOf(1000, 55));
    requests = [];
    const out = await loadModel("m1", deps());
    expect(new Uint8Array(out)).toEqual(whole);
    expect(requests).toContain(`/models/m1/${manifest.parts[0]!.file}`);
  });

  it("cancelling mid-download leaves no cache entry", async () => {
    const ctl = new AbortController();
    let n = 0;
    const d = deps({
      fetch: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("manifest.json")) return new Response(JSON.stringify(manifest));
        if (++n === 2) ctl.abort();
        return new Response(net.get(url) as BodyInit);
      }) as typeof fetch,
    });
    await expect(loadModel("m1", d, { signal: ctl.signal })).rejects.toThrow("aborted");
    // no model entry; only the remembered manifest (a few hundred bytes, no model data) may exist
    expect((await caches.keys()).filter((k) => k !== "models-manifests")).toEqual([]);
  });

  it("a trusted cache survives a later cancel or network failure: only the unfinished download is thrown away", async () => {
    await loadModel("m1", deps());
    // cancelled while a (revalidated) load is in progress
    const ctl = new AbortController();
    ctl.abort();
    await expect(loadModel("m1", deps(), { signal: ctl.signal })).rejects.toThrow("aborted");
    expect(await caches.has(`models-${manifest.sha256}`)).toBe(true);
    // a damaged part plus a dead network: the entry stays so the other parts are not lost... and a retry online repairs it
    const entries = caches.store.get(`models-${manifest.sha256}`)!;
    entries.set(`/models/m1/${manifest.parts[0]!.file}`, bytesOf(1000, 55));
    const dead = deps({ fetch: (async (input: RequestInfo | URL) => { if (String(input).endsWith("manifest.json")) return new Response(JSON.stringify(manifest)); throw new TypeError("offline"); }) as typeof fetch });
    await expect(loadModel("m1", dead)).rejects.toThrow("model_unavailable");
    expect(await caches.has(`models-${manifest.sha256}`)).toBe(true);
    const out = await loadModel("m1", deps());
    expect(new Uint8Array(out)).toEqual(whole);
  });

  it("a half-finished cache entry (no completion marker) is not trusted", async () => {
    const c = await caches.open(`models-${manifest.sha256}`);
    await c.put(`/models/m1/${manifest.parts[0]!.file}`, new Response(parts[0] as BodyInit));
    const out = await loadModel("m1", deps());
    expect(new Uint8Array(out)).toEqual(whole);
    // it was started again from scratch: every part came from the network
    expect(requests.filter((r) => r.includes(".part"))).toHaveLength(3);
  });

  it("works without Cache Storage (private windows): it downloads every time", async () => {
    const out = await loadModel("m1", deps({ caches: undefined }));
    expect(new Uint8Array(out)).toEqual(whole);
  });

  it("works offline after one successful load: the manifest is remembered too", async () => {
    await loadModel("m1", deps());
    const offline = deps({ fetch: (async () => { throw new TypeError("offline"); }) as typeof fetch });
    const out = await loadModel("m1", offline);
    expect(new Uint8Array(out)).toEqual(whole);
  });

  it("a remembered manifest does not help when the parts were never downloaded", async () => {
    const c = await caches.open("models-manifests");
    await c.put("/models/m1/manifest.json", new Response(JSON.stringify(manifest)));
    const offline = deps({ fetch: (async () => { throw new TypeError("offline"); }) as typeof fetch });
    await expect(loadModel("m1", offline)).rejects.toThrow("model_unavailable");
  });

  it("an unreachable network gives model_unavailable", async () => {
    const d = deps({ fetch: (async () => { throw new TypeError("offline"); }) as typeof fetch });
    await expect(loadModel("m1", d)).rejects.toThrow("model_unavailable");
  });

  it("a manifest answered with an HTML page (a dev server without the built assets) says the assets are missing", async () => {
    const d = deps({ fetch: (async () => new Response("<!doctype html><title>app</title>", { headers: { "content-type": "text/html; charset=utf-8" } })) as typeof fetch });
    await expect(loadModel("m1", d)).rejects.toThrow("ai_assets_missing");
  });

  it("an HTML answer does not hide a model that was already downloaded: the remembered manifest is used", async () => {
    await loadModel("m1", deps());
    const html = deps({ fetch: (async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } })) as typeof fetch });
    const out = await loadModel("m1", html);
    expect(new Uint8Array(out)).toEqual(whole);
  });

  it("refuses an id that is not a plain model name", async () => {
    await expect(loadModel("../x", deps())).rejects.toThrow("model_unavailable");
  });
});

describe("isHtmlResponse", () => {
  it("recognises an HTML content type and nothing else", () => {
    expect(isHtmlResponse("text/html")).toBe(true);
    expect(isHtmlResponse("text/html; charset=utf-8")).toBe(true);
    expect(isHtmlResponse("TEXT/HTML")).toBe(true);
    for (const other of ["application/json", "application/json; charset=utf-8", "text/javascript", "application/wasm", "", null]) expect(isHtmlResponse(other)).toBe(false);
  });
});

describe("purgeIncompleteModels", () => {
  it("deletes model caches that never got their completion marker and keeps finished ones and the manifest memory", async () => {
    const caches = new FakeCaches();
    const done = await caches.open("models-done");
    await done.put("/models/a/p/a.part0", new Response("x"));
    await done.put("/models/a/.complete", new Response("ok"));
    const half = await caches.open("models-half");
    await half.put("/models/b/p/b.part0", new Response("x"));
    await caches.open("models-empty");
    await (await caches.open("models-manifests")).put("/models/a/manifest.json", new Response("{}"));
    await (await caches.open("forge-123")).put("/index.html", new Response("<html>"));
    await purgeIncompleteModels(caches as unknown as CacheStorage);
    expect((await caches.keys()).sort()).toEqual(["forge-123", "models-done", "models-manifests"]);
  });
  it("never throws: no Cache Storage, or one that fails", async () => {
    await expect(purgeIncompleteModels(undefined)).resolves.toBeUndefined();
    const broken = { keys: async () => { throw new Error("blocked"); } } as unknown as CacheStorage;
    await expect(purgeIncompleteModels(broken)).resolves.toBeUndefined();
  });
});

describe("requestPersistence", () => {
  it("asks the browser to keep the site's storage, once per call, and never throws", async () => {
    const persist = vi.fn(async () => true);
    await requestPersistence({ persist } as unknown as StorageManager);
    expect(persist).toHaveBeenCalledTimes(1);
    await expect(requestPersistence({ persist: async () => { throw new Error("no"); } } as unknown as StorageManager)).resolves.toBeUndefined();
    await expect(requestPersistence({} as StorageManager)).resolves.toBeUndefined();
    await expect(requestPersistence(undefined)).resolves.toBeUndefined();
  });
  it("does not ask again when the storage is already persistent", async () => {
    const persist = vi.fn(async () => true);
    await requestPersistence({ persisted: async () => true, persist } as unknown as StorageManager);
    expect(persist).not.toHaveBeenCalled();
  });
});
