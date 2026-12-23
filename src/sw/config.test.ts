// image-forge's own service-worker and precache values, pinned by the cases that pinned them before they moved
// into react-shared.
import { describe, expect, it } from "vitest";
import { routeFor } from "@workspaces/shared/sw";
import { buildPrecacheList, cacheName } from "@workspaces/shared/vite";
import { IMAGE_FORGE_PRECACHE, IMAGE_FORGE_RULES, SW_CACHE_PREFIX } from "./config";

const list_ = (files: readonly string[]) => buildPrecacheList(files, IMAGE_FORGE_PRECACHE);

const ORIGIN = "https://forge.example";
const PRE = new Set(["/", "/index.html", "/theme-init.js", "/brand/icon-192.png"]);
const r = (path: string, over: { method?: string; mode?: string; origin?: string } = {}) =>
  routeFor({ method: over.method ?? "GET", mode: over.mode ?? "no-cors", url: `${over.origin ?? ORIGIN}${path}` }, ORIGIN, PRE, IMAGE_FORGE_RULES);

describe("routeFor", () => {
  it("never touches /api/* (counters are network only)", () => {
    expect(r("/api/events")).toBe("ignore");
    expect(r("/api")).toBe("ignore");
    expect(r("/api/anything", { mode: "navigate" })).toBe("ignore");
  });
  it("ignores non-GET and cross-origin requests", () => {
    expect(r("/assets/a.js", { method: "POST" })).toBe("ignore");
    expect(r("/assets/a.js", { origin: "https://evil.example" })).toBe("ignore");
  });
  it("navigations are network-first", () => {
    expect(r("/", { mode: "navigate" })).toBe("navigate");
    expect(r("/whatever", { mode: "navigate" })).toBe("navigate");
  });
  it("hashed assets are cache-first", () => {
    expect(r("/assets/forge.worker-abc.js")).toBe("assets");
    expect(r("/assets/image_forge_wasm_bg-x.wasm")).toBe("assets");
  });
  it("the self-hosted ONNX Runtime files are stored on first use, so the AI features work offline after one run", () => {
    expect(r("/ort/ort.jspi.min.mjs")).toBe("assets");
    expect(r("/ort/ort-wasm-simd-threaded.wasm")).toBe("assets");
    expect(r("/ort/../api/events")).toBe("ignore");
  });
  it("painted backgrounds are stored on first use, so the page keeps its look offline", () => {
    expect(r("/backgrounds/dark-1.0123abcd.avif")).toBe("assets");
    expect(r("/backgrounds/backgrounds.json")).toBe("ignore"); // not hashed: always asked of the network so a repaint is seen
    expect(r("/backgrounds/../api/events")).toBe("ignore");
  });
  it("the models are not touched by the service worker (they have their own verified cache)", () => {
    expect(r("/models/isnet-general-use/manifest.json")).toBe("ignore");
    expect(r("/models/isnet-general-use/p/isnet-general-use.60920e99.part0")).toBe("ignore");
  });
  it("other precached files are served from the precache", () => {
    expect(r("/theme-init.js")).toBe("precache");
    expect(r("/brand/icon-192.png")).toBe("precache");
  });
  it("anything else is left to the network, and a query string cannot reach the cache", () => {
    expect(r("/sw.js")).toBe("ignore");
    expect(r("/unknown.txt")).toBe("ignore");
    expect(r("/assets/../api/events")).toBe("ignore");
  });
});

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
  const list = list_(dist);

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
    const l = list_([...dist, "assets/image_forge_provenance_bg-x.wasm", "assets/image_forge_provenance-y.js", "assets/provenance.worker-z.js"]);
    expect(l.some((p) => p.includes("provenance"))).toBe(false);
    expect(l).toContain("/assets/image_forge_wasm_bg-def.wasm");
  });
  it("precaches the AVIF encoder: it is loaded lazily by pages, but must work offline like before the split", () => {
    const l = list_([...dist, "assets/image_forge_avif_bg-a.wasm", "assets/image_forge_avif-b.js"]);
    expect(l).toContain("/assets/image_forge_avif_bg-a.wasm");
    expect(l).toContain("/assets/image_forge_avif-b.js");
  });
  it("leaves the threads AVIF encoder to the runtime cache: it only helps online, the single-thread one covers offline", () => {
    const l = list_([...dist, "assets/image_forge_avif_mt_bg-a.wasm", "assets/image_forge_avif_mt-b.js"]);
    expect(l.some((p) => p.includes("avif_mt"))).toBe(false);
  });
  it("never precaches the self-hosted ONNX Runtime files or the models: they are large and used on demand", () => {
    const l = list_([...dist, "ort/ort.jspi.min.mjs", "ort/ort-wasm-simd-threaded.jspi.wasm", "models/isnet-general-use/manifest.json", "models/isnet-general-use/p/x.part0"]);
    expect(l.some((p) => p.startsWith("/ort/") || p.startsWith("/models/"))).toBe(false);
  });
  it("leaves the painted backgrounds to the runtime cache: only the current theme's picture is ever needed", () => {
    const l = list_([...dist, "backgrounds/dark-1.0123abcd.avif", "backgrounds/dark-1.0123abcd.webp", "backgrounds/backgrounds.json"]);
    expect(l.some((p) => p.startsWith("/backgrounds/"))).toBe(false);
  });
  it("never lists an API path", () => {
    expect(list_([...dist, "api/events"]).some((p) => p.startsWith("/api"))).toBe(false);
  });
  it("is sorted, free of duplicates and uses forward slashes", () => {
    expect(list).toEqual([...new Set(list)].sort());
    expect(list_(["brand\\icon-192.png", "index.html"])).toContain("/brand/icon-192.png");
  });
});

describe("cacheName", () => {
  it("keeps image-forge's cache names: forge-<hash>", () => {
    expect(SW_CACHE_PREFIX).toBe("forge-");
    expect(cacheName("0123abcd", SW_CACHE_PREFIX)).toBe("forge-0123abcd");
  });
});
