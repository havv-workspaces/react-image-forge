export type Route = "ignore" | "navigate" | "assets" | "precache";

export interface RequestLike {
  method: string;
  mode: string;
  url: string;
}

/**
 * How the service worker treats a request. "ignore" means no `respondWith`: the browser goes to the network as
 * if there were no worker. `/api/*` is always ignored (the anonymous counters must reach the server or fail),
 * and only same-origin GETs are ever answered from the cache.
 */
export function routeFor(req: RequestLike, origin: string, precache: ReadonlySet<string>): Route {
  if (req.method !== "GET") return "ignore";
  let url: URL;
  try {
    url = new URL(req.url);
  } catch {
    return "ignore";
  }
  if (url.origin !== origin) return "ignore";
  const path = url.pathname;
  if (path === "/api" || path.startsWith("/api/")) return "ignore";
  if (req.mode === "navigate") return "navigate";
  // hashed build output, the self-hosted ONNX Runtime and the painted backgrounds (stored on first use; the cache name
  // changes with every build)
  if (path === "/backgrounds/backgrounds.json") return "ignore"; // the one unhashed file there: a repaint must be seen
  if (path.startsWith("/assets/") || path.startsWith("/ort/") || path.startsWith("/backgrounds/")) return "assets";
  if (precache.has(path)) return "precache";
  return "ignore";
}

/** Navigation answer: use the cached shell when the network failed (null) or the server errored (5xx). */
export function useCachedShell(status: number | null): boolean {
  return status === null || status >= 500;
}
