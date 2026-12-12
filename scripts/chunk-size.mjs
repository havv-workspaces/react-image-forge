// Prints the gzip size of each scene chunk of the built app and fails when one is over 8 KB:
// `pnpm build && node scripts/chunk-size.mjs`.
import { gzipSync } from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const LIMIT = 8192;
const SCENES = ["notebook", "workshop", "starry", "terminal"];

/** The scene chunks among built file names (`<scene>-<hash>.js`), in scene order. */
export function sceneChunkNames(files) {
  return SCENES.flatMap((s) => files.filter((f) => new RegExp(`^${s}-[A-Za-z0-9_-]+\\.js$`).test(f)));
}

/** The names whose size (bytes) is over `limit`. */
export function overBudget(sizes, limit) {
  return Object.entries(sizes).filter(([, n]) => n > limit).map(([name]) => name);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "assets");
  const names = sceneChunkNames(fs.readdirSync(dir));
  if (names.length !== SCENES.length) {
    console.error(`expected ${SCENES.length} scene chunks in ${dir}, found ${names.length}: build first`);
    process.exit(1);
  }
  const sizes = Object.fromEntries(names.map((n) => [n, gzipSync(fs.readFileSync(path.join(dir, n))).length]));
  for (const [n, s] of Object.entries(sizes)) console.log(`${n}: ${s} B gzip`);
  const over = overBudget(sizes, LIMIT);
  if (over.length) {
    console.error(`over ${LIMIT} B: ${over.join(", ")}`);
    process.exit(1);
  }
}
