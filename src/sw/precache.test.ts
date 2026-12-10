import { describe, expect, it } from "vitest";
import { buildHash, buildPrecacheList, cacheName } from "./precache";

describe("buildPrecacheList", () => {
  const dist = [
    "index.html",
    "_headers",
    "sw.js",
    "theme-init.js",
    "tt-policy.js",
    "manifest.webmanifest",
    "brand/icon-192.png",
    "brand/mun-favicon.png",
    "assets/index-abc.js",
    "assets/index-abc.js.map",
    "assets/image_forge_wasm_bg-def.wasm",
    "assets/forge.worker-ghi.js",
  ];
  const list = buildPrecacheList(dist);

  it("includes the shell, hashed assets and the wasm module", () => {
    expect(list).toContain("/");
    expect(list).toContain("/index.html");
    expect(list).toContain("/assets/index-abc.js");
    expect(list).toContain("/assets/image_forge_wasm_bg-def.wasm");
    expect(list).toContain("/assets/forge.worker-ghi.js");
    expect(list).toContain("/manifest.webmanifest");
  });
  it("excludes the worker itself, headers, source maps and unused artwork", () => {
    for (const bad of ["/sw.js", "/_headers", "/assets/index-abc.js.map", "/brand/mun-favicon.png"]) expect(list).not.toContain(bad);
  });
  it("leaves the large optional Content Credentials verifier to the runtime cache", () => {
    const l = buildPrecacheList([...dist, "assets/image_forge_provenance_bg-x.wasm", "assets/image_forge_provenance-y.js", "assets/provenance.worker-z.js"]);
    expect(l.some((p) => p.includes("provenance"))).toBe(false);
    expect(l).toContain("/assets/image_forge_wasm_bg-def.wasm");
  });
  it("precaches the AVIF encoder: it is loaded lazily by pages, but must work offline like before the split", () => {
    const l = buildPrecacheList([...dist, "assets/image_forge_avif_bg-a.wasm", "assets/image_forge_avif-b.js"]);
    expect(l).toContain("/assets/image_forge_avif_bg-a.wasm");
    expect(l).toContain("/assets/image_forge_avif-b.js");
  });
  it("leaves the threads AVIF encoder to the runtime cache: it only helps online, the single-thread one covers offline", () => {
    const l = buildPrecacheList([...dist, "assets/image_forge_avif_mt_bg-a.wasm", "assets/image_forge_avif_mt-b.js"]);
    expect(l.some((p) => p.includes("avif_mt"))).toBe(false);
  });
  it("never precaches the self-hosted ONNX Runtime files or the models: they are large and used on demand", () => {
    const l = buildPrecacheList([...dist, "ort/ort.jspi.min.mjs", "ort/ort-wasm-simd-threaded.jspi.wasm", "models/isnet-general-use/manifest.json", "models/isnet-general-use/p/x.part0"]);
    expect(l.some((p) => p.startsWith("/ort/") || p.startsWith("/models/"))).toBe(false);
  });
  it("leaves the painted backgrounds to the runtime cache: only the current theme's picture is ever needed", () => {
    const l = buildPrecacheList([...dist, "backgrounds/dark-1.0123abcd.avif", "backgrounds/dark-1.0123abcd.webp", "backgrounds/backgrounds.json"]);
    expect(l.some((p) => p.startsWith("/backgrounds/"))).toBe(false);
  });
  it("never lists an API path", () => {
    expect(buildPrecacheList([...dist, "api/events"]).some((p) => p.startsWith("/api"))).toBe(false);
  });
  it("is sorted, free of duplicates and uses forward slashes", () => {
    expect(list).toEqual([...new Set(list)].sort());
    expect(buildPrecacheList(["brand\\icon-192.png", "index.html"])).toContain("/brand/icon-192.png");
  });
});

describe("cacheName", () => {
  it("is forge-<hash> and rejects anything that is not a short hex hash", () => {
    expect(cacheName("0123abcd")).toBe("forge-0123abcd");
    expect(() => cacheName("../x")).toThrow();
    expect(() => cacheName("")).toThrow();
  });
});

describe("buildHash", () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  const base = [{ name: "/index.html", bytes: enc("a") }, { name: "/sw", bytes: enc("code") }];
  it("is 16 hex characters and deterministic", () => {
    expect(buildHash(base)).toMatch(/^[0-9a-f]{16}$/);
    expect(buildHash(base)).toBe(buildHash([...base]));
  });
  it("changes when a file's bytes, a file's name or the worker code changes", () => {
    const h = buildHash(base);
    expect(buildHash([base[0]!, { name: "/sw", bytes: enc("code2") }])).not.toBe(h);
    expect(buildHash([{ name: "/index.htm", bytes: enc("a") }, base[1]!])).not.toBe(h);
    expect(buildHash([{ name: "/index.html", bytes: enc("b") }, base[1]!])).not.toBe(h);
  });
  it("does not depend on input order", () => {
    expect(buildHash([...base].reverse())).toBe(buildHash(base));
  });
  it("cannot be confused by moving bytes between a name and its content", () => {
    expect(buildHash([{ name: "/a", bytes: enc("bc") }])).not.toBe(buildHash([{ name: "/ab", bytes: enc("c") }]));
  });
});
