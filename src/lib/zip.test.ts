import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { zipFiles } from "./zip";

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

describe("zipFiles", () => {
  it("round trips names and bytes", async () => {
    const a = new Uint8Array([1, 2, 3]);
    const b = new Uint8Array([9, 8, 7, 6]);
    const blob = await zipFiles([
      { name: "a.webp", bytes: a },
      { name: "b.webp", bytes: b },
    ]);
    expect(blob.type).toBe("application/zip");
    const out = unzipSync(await bytesOf(blob));
    expect(Object.keys(out).sort()).toEqual(["a.webp", "b.webp"]);
    expect([...out["a.webp"]!]).toEqual([1, 2, 3]);
    expect([...out["b.webp"]!]).toEqual([9, 8, 7, 6]);
  });

  it("stores entries without compression", async () => {
    const data = new Uint8Array(4096);
    const blob = await zipFiles([{ name: "z.bin", bytes: data }]);
    expect(blob.size).toBeGreaterThan(4096);
  });

  it("keeps duplicate names unique instead of dropping entries", async () => {
    const blob = await zipFiles([
      { name: "p.webp", bytes: new Uint8Array([1]) },
      { name: "P.webp", bytes: new Uint8Array([2]) },
      { name: "p.webp", bytes: new Uint8Array([3]) },
    ]);
    const out = unzipSync(await bytesOf(blob));
    expect(Object.keys(out)).toHaveLength(3);
    expect(Object.values(out).map((v) => v[0]).sort()).toEqual([1, 2, 3]);
  });

  it("resolves a valid empty zip for an empty list", async () => {
    const blob = await zipFiles([]);
    expect(blob.type).toBe("application/zip");
    expect(Object.keys(unzipSync(await bytesOf(blob)))).toEqual([]);
  });

  it("rejects with zip_too_large before allocating", async () => {
    const huge = { byteLength: 1.2 * 1024 ** 3 } as unknown as Uint8Array;
    await expect(
      zipFiles([
        { name: "a", bytes: huge },
        { name: "b", bytes: huge },
      ]),
    ).rejects.toThrow(new Error("zip_too_large"));
  });

  it("3,000 duplicate-named entries are fast and all kept", async () => {
    const files = Array.from({ length: 3000 }, (_, i) => ({
      name: i % 2 ? "P.webp" : "p.webp",
      bytes: new Uint8Array([i & 255]),
    }));
    const t0 = performance.now();
    const blob = await zipFiles(files);
    expect(performance.now() - t0).toBeLessThan(1500);
    const names = Object.keys(unzipSync(await bytesOf(blob)));
    expect(names).toHaveLength(3000);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(3000);
  });
});
