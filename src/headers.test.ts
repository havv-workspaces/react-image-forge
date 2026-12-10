import { describe, expect, it } from "vitest";
import fs from "node:fs";

const headers = fs.readFileSync("public/_headers", "utf8").replace(/\r\n/g, "\n");
const rule = (path: string) => new RegExp(`^${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n((?: {2}.+\\n?)+)`, "m").exec(headers)?.[1] ?? "";

describe("public/_headers", () => {
  it("caches the content-addressed model parts forever", () => {
    expect(rule("/models/:id/p/*")).toMatch(/Cache-Control: public, max-age=31536000, immutable/);
  });
  it("revalidates the model manifest and the self-hosted ONNX Runtime files (their names do not change)", () => {
    expect(rule("/models/:id/manifest.json")).toMatch(/Cache-Control: no-cache/);
    expect(rule("/ort/*")).toMatch(/Cache-Control: no-cache/);
  });
  it("caches the content-hashed background pictures forever, but revalidates the manifest that names them", () => {
    expect(rule("/backgrounds/*")).toMatch(/Cache-Control: public, max-age=31536000, immutable/);
    const manifest = rule("/backgrounds/backgrounds.json");
    expect(manifest).toMatch(/! Cache-Control/); // detach the long cache of the rule above
    expect(manifest).toMatch(/Cache-Control: no-cache/);
    expect(manifest.indexOf("! Cache-Control")).toBeLessThan(manifest.indexOf("Cache-Control: no-cache"));
  });
  it("keeps the isolation and Trusted Types policy on every path", () => {
    const all = rule("/*");
    for (const h of ["Content-Security-Policy", "Cross-Origin-Opener-Policy: same-origin", "Cross-Origin-Embedder-Policy: require-corp"]) expect(all).toContain(h);
  });
});
