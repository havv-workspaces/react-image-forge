import { fileURLToPath } from "node:url";
import { build } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { ortPlugin, serviceWorkerPlugin } from "@workspaces/shared/vite";
import { IMAGE_FORGE_PRECACHE, SW_CACHE_PREFIX } from "./src/sw/config.ts";

// Reserved ports: 5180 (dev), 4180 (preview). Never 5173.
export default defineConfig({
  plugins: [
    react(),
    ortPlugin({ ortDist: fileURLToPath(new URL("node_modules/onnxruntime-web/dist", import.meta.url)) }),
    serviceWorkerPlugin({ name: "image-forge-sw", entry: "src/sw/sw.ts", hashFiles: ["src/sw/sw.ts", "src/sw/config.ts"], cachePrefix: SW_CACHE_PREFIX, precache: IMAGE_FORGE_PRECACHE, build }),
  ],
  // The shared library is linked from vendor/ (a junction locally, a checkout in CI): force one copy of
  // React whichever node_modules the shared sources resolve from.
  resolve: { dedupe: ["react", "react-dom"] },
  server: { port: 5180, strictPort: true },
  preview: { port: 4180, strictPort: true },
  // CSP has no data: for fonts/workers: never inline assets (fonts, wasm).
  build: { assetsInlineLimit: 0 },
  worker: { format: "es" },
  // Playwright specs live in e2e/ and run with `pnpm e2e`, not under vitest.
  test: { exclude: ["e2e/**", "node_modules/**", "dist/**", "vendor/**", "art/**"] }, // art/ has node:test files
});
