/// <reference lib="webworker" />
// Offline shell. Built to /sw.js by the plugin in @workspaces/shared/vite (which defines __PRECACHE__ and __CACHE__).
import { runServiceWorker } from "@workspaces/shared/sw";
import { IMAGE_FORGE_RULES, SW_CACHE_PREFIX } from "./config";

declare const __PRECACHE__: string[];
declare const __CACHE__: string;

runServiceWorker(self as unknown as ServiceWorkerGlobalScope, { cache: __CACHE__, cachePrefix: SW_CACHE_PREFIX, precache: __PRECACHE__, rules: IMAGE_FORGE_RULES });
