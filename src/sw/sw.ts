/// <reference lib="webworker" />
// Offline shell. Built to /sw.js by vite-plugin-sw.ts (which defines __PRECACHE__ and __CACHE__).
// Stores only the app's own files; never /api/* and never anything a user drops (those are blobs in memory).
import { routeFor, useCachedShell } from "./policy";

declare const __PRECACHE__: string[];
declare const __CACHE__: string;

const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = __CACHE__;
const PRECACHE = new Set(__PRECACHE__);

sw.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // All or nothing: one failed file fails the install, so the previous worker stays in charge.
      // A few files at a time, so a slow connection is not asked for everything at once.
      for (let i = 0; i < __PRECACHE__.length; i += 4) {
        await Promise.all(
          __PRECACHE__.slice(i, i + 4).map(async (path) => {
            const res = await fetch(new Request(path, { cache: "reload" }));
            if (!res.ok) throw new Error(`precache ${path}: ${res.status}`);
            await cache.put(path, res);
          }),
        );
      }
      await sw.skipWaiting();
    })(),
  );
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith("forge-") && key !== CACHE) await caches.delete(key);
      await sw.clients.claim();
    })(),
  );
});

async function fromCacheThenNetwork(request: Request, store: boolean): Promise<Response> {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (store && res.status === 200 && res.type === "basic") await cache.put(request, res.clone());
  return res;
}

sw.addEventListener("fetch", (event) => {
  const { request } = event;
  const route = routeFor(request, sw.location.origin, PRECACHE);
  if (route === "ignore") return;
  if (route === "navigate") {
    event.respondWith(
      (async () => {
        const res = await fetch(request).catch(() => null);
        if (res && !useCachedShell(res.status)) return res;
        const shell = await (await caches.open(CACHE)).match("/index.html");
        return shell ?? res ?? Response.error();
      })(),
    );
    return;
  }
  event.respondWith(fromCacheThenNetwork(request, route === "assets"));
});
