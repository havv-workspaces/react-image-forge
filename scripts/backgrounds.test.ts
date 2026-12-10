import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "backgrounds");
const MAX_BYTES = 150_000;
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, "backgrounds.json"), "utf8")) as Record<string, { n: number; avif: string; webp: string; bytes: { avif: number; webp: number }; width: number; height: number }[]>;
const read = (f: string) => fs.readFileSync(path.join(DIR, f));
const sha8 = (b: Buffer) => createHash("sha256").update(b).digest("hex").slice(0, 8);

describe("generated backgrounds", () => {
  it("has two variants for each of the four scenes, numbered 1..2", () => {
    expect(Object.keys(manifest).sort()).toEqual(["notebook", "starry", "terminal", "workshop"]);
    for (const [theme, list] of Object.entries(manifest)) expect(list.map((v) => v.n), theme).toEqual([1, 2]);
  });

  it("lists files that exist, are the right format, and weigh at most 150 KB each", () => {
    for (const [theme, list] of Object.entries(manifest)) {
      for (const v of list) {
        const avif = read(v.avif);
        const webp = read(v.webp);
        expect(avif.subarray(4, 12).toString("latin1"), `${theme}-${v.n} avif`).toBe("ftypavif");
        expect(webp.subarray(0, 4).toString("latin1") + webp.subarray(8, 12).toString("latin1"), `${theme}-${v.n} webp`).toBe("RIFFWEBP");
        expect(avif.length, `${theme}-${v.n}.avif`).toBeLessThanOrEqual(MAX_BYTES);
        expect(webp.length, `${theme}-${v.n}.webp`).toBeLessThanOrEqual(MAX_BYTES);
        expect(v.bytes).toEqual({ avif: avif.length, webp: webp.length });
        expect(v.width / v.height).toBeCloseTo(1.6, 2);
      }
    }
  });

  it("no scene reuses another scene's pictures (every picture in the set is different)", () => {
    const all = Object.values(manifest).flatMap((l) => l.map((v) => sha8(read(v.avif))));
    expect(new Set(all).size).toBe(all.length);
  });

  it("the painter asks for a software canvas: GPU rasterisation of gradients is not reproducible, and the pictures must be", () => {
    const script = fs.readFileSync(path.join(DIR, "..", "..", "scripts", "paint-backgrounds.mjs"), "utf8");
    expect(script).toMatch(/getContext\("2d", \{ willReadFrequently: true \}\)/);
  });

  it("names every file after its content hash and has no file the manifest does not list", () => {
    const listed = new Set<string>(["backgrounds.json"]);
    for (const [theme, list] of Object.entries(manifest)) {
      for (const v of list) {
        for (const [ext, name] of [["avif", v.avif], ["webp", v.webp]] as const) {
          listed.add(name);
          expect(name, `${theme}-${v.n}`).toBe(`${theme}-${v.n}.${sha8(read(name))}.${ext}`);
        }
      }
    }
    expect(fs.readdirSync(DIR).filter((f) => !f.startsWith(".") && f !== "Thumbs.db").sort()).toEqual([...listed].sort());
  });

  it("the variants of a theme are different pictures", () => {
    for (const [theme, list] of Object.entries(manifest)) {
      expect(new Set(list.map((v) => sha8(read(v.avif)))).size, theme).toBe(2);
    }
  });
});
