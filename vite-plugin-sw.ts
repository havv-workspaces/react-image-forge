import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { build, type Plugin } from "vite";
import { buildHash, buildPrecacheList, cacheName } from "./src/sw/precache.ts";

/** Walks `dir` and returns relative paths with forward slashes. */
function distFiles(dir: string): string[] {
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name)) : [relative(dir, join(d, e.name)).replaceAll("\\", "/")],
    );
  return walk(dir);
}

/** After the app build: compute the precache list and a content hash, then build src/sw/sw.ts to dist/sw.js. */
export function serviceWorkerPlugin(): Plugin {
  let outDir = "dist";
  let root = process.cwd();
  return {
    name: "image-forge-sw",
    apply: "build",
    configResolved(cfg) {
      outDir = resolve(cfg.root, cfg.build.outDir);
      root = cfg.root;
    },
    async closeBundle() {
      // The nested library build below also runs this hook; it has no index.html, so skip it.
      if (!distFiles(outDir).includes("index.html")) return;
      const list = buildPrecacheList(distFiles(outDir));
      const items = list.map((p) => ({ name: p, bytes: readFileSync(join(outDir, p === "/" ? "index.html" : p.slice(1))) }));
      // the worker's own code is part of the build identity: a routing change must not reuse the old cache name
      for (const f of ["sw.ts", "policy.ts"]) items.push({ name: `sw:${f}`, bytes: readFileSync(resolve(root, "src/sw", f)) });
      const name = cacheName(buildHash(items));
      await build({
        configFile: false,
        root,
        logLevel: "warn",
        publicDir: false,
        define: { __PRECACHE__: JSON.stringify(list), __CACHE__: JSON.stringify(name) },
        build: {
          outDir,
          emptyOutDir: false,
          minify: true,
          lib: { entry: resolve(root, "src/sw/sw.ts"), formats: ["iife"], name: "forgeSw", fileName: () => "sw.js" },
        },
      });
    },
  };
}
