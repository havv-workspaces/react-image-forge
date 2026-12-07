import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Reserved ports: 5180 (dev), 4180 (preview). Never 5173.
export default defineConfig({
  plugins: [react()],
  server: { port: 5180, strictPort: true },
  preview: { port: 4180, strictPort: true },
  worker: { format: "es" },
});
