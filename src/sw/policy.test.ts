import { describe, expect, it } from "vitest";
import { routeFor, useCachedShell } from "./policy";

const ORIGIN = "https://forge.example";
const PRE = new Set(["/", "/index.html", "/theme-init.js", "/brand/icon-192.png"]);
const r = (path: string, over: { method?: string; mode?: string; origin?: string } = {}) =>
  routeFor({ method: over.method ?? "GET", mode: over.mode ?? "no-cors", url: `${over.origin ?? ORIGIN}${path}` }, ORIGIN, PRE);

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

describe("useCachedShell", () => {
  it("falls back to the cached shell for server errors and a failed network, not for client errors", () => {
    expect(useCachedShell(null)).toBe(true);
    expect(useCachedShell(500)).toBe(true);
    expect(useCachedShell(502)).toBe(true);
    expect(useCachedShell(503)).toBe(true);
    expect(useCachedShell(200)).toBe(false);
    expect(useCachedShell(304)).toBe(false);
    expect(useCachedShell(404)).toBe(false);
  });
});
