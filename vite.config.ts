import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { serviceWorkerPlugin } from "./vite-plugin-sw.ts";
import { ortPlugin } from "./vite-plugin-ort.ts";

// Reserved ports: 5180 (dev), 4180 (preview). Never 5173.
export default defineConfig({
  plugins: [react(), ortPlugin(), serviceWorkerPlugin()],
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
