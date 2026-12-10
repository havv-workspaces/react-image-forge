import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { canStreamZip, checkStreamable, MAX_STREAM_ZIP_BYTES, pickZipHandle, zipFiles, zipToFile } from "./zip";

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

class FakeWritable {
  chunks: Uint8Array[] = [];
  closed = false;
  aborted = false;
  failAfter = Infinity;
  async write(chunk: Uint8Array) {
    if (this.chunks.length >= this.failAfter) throw new Error("disk full");
    this.chunks.push(chunk.slice());
  }
  async close() {
    this.closed = true;
  }
  async abort() {
    this.aborted = true;
  }
  bytes(): Uint8Array {
    const out = new Uint8Array(this.chunks.reduce((n, c) => n + c.length, 0));
    let o = 0;
    for (const c of this.chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }
}
const handleFor = (w: FakeWritable) => ({ createWritable: async () => w }) as unknown as Parameters<typeof zipToFile>[1];

describe("zipToFile", () => {
  it("writes a ZIP whose entries round-trip, then closes the file", async () => {
    const w = new FakeWritable();
    await zipToFile(
      [
        { name: "a.webp", bytes: new Uint8Array([1, 2, 3]) },
        { name: "b.webp", bytes: new Uint8Array([9, 8, 7, 6]) },
      ],
      handleFor(w),
    );
    expect(w.closed).toBe(true);
    expect(w.aborted).toBe(false);
    const out = unzipSync(w.bytes());
    expect(Object.keys(out).sort()).toEqual(["a.webp", "b.webp"]);
    expect([...out["b.webp"]!]).toEqual([9, 8, 7, 6]);
  });

  it("keeps duplicate names unique", async () => {
    const w = new FakeWritable();
    await zipToFile([{ name: "p.webp", bytes: new Uint8Array([1]) }, { name: "P.webp", bytes: new Uint8Array([2]) }], handleFor(w));
    expect(Object.keys(unzipSync(w.bytes()))).toHaveLength(2);
  });

  it("aborts the file (never closes it) and rejects when a write fails", async () => {
    const w = new FakeWritable();
    w.failAfter = 1;
    await expect(zipToFile([{ name: "a", bytes: new Uint8Array(10) }, { name: "b", bytes: new Uint8Array(10) }], handleFor(w))).rejects.toThrow("disk full");
    expect(w.aborted).toBe(true);
    expect(w.closed).toBe(false);
  });

  it("aborts when the caller cancels through the signal, without an unhandled rejection", async () => {
    const w = new FakeWritable();
    const ctl = new AbortController();
    ctl.abort();
    await expect(zipToFile([{ name: "a", bytes: new Uint8Array(10) }], handleFor(w), ctl.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(w.aborted).toBe(true);
    expect(w.closed).toBe(false);
  });

  it("refuses an archive beyond the classic ZIP limit before opening the file", async () => {
    let opened = false;
    const handle = { createWritable: async () => ((opened = true), new FakeWritable()) } as unknown as Parameters<typeof zipToFile>[1];
    const huge = { byteLength: MAX_STREAM_ZIP_BYTES / 2 + 1 } as unknown as Uint8Array;
    await expect(zipToFile([{ name: "a", bytes: huge }, { name: "b", bytes: huge }], handle)).rejects.toThrow(new Error("zip_too_large"));
    expect(opened).toBe(false);
  });

  it("refuses more entries than a classic ZIP directory can count, before opening the file", async () => {
    const many = Array.from({ length: 65_536 }, (_, i) => ({ name: `f${i}`, bytes: new Uint8Array(0) }));
    expect(() => checkStreamable(many)).toThrow(new Error("zip_too_large"));
    expect(() => checkStreamable(many.slice(1))).not.toThrow();
    let opened = false;
    const handle = { createWritable: async () => ((opened = true), new FakeWritable()) } as unknown as Parameters<typeof zipToFile>[1];
    await expect(zipToFile(many, handle)).rejects.toThrow(new Error("zip_too_large"));
    expect(opened).toBe(false);
  });

  it("still closes cleanly for an empty list", async () => {
    const w = new FakeWritable();
    await zipToFile([], handleFor(w));
    expect(w.closed).toBe(true);
    expect(Object.keys(unzipSync(w.bytes()))).toEqual([]);
  });
});

describe("save picker", () => {
  it("is used only where showSaveFilePicker exists (Chromium), not Firefox or Safari", () => {
    expect(canStreamZip({})).toBe(false);
    expect(canStreamZip({ showSaveFilePicker: () => {} })).toBe(true);
  });
  it("asks for a .zip named image-forge.zip", async () => {
    let seen: unknown;
    const handle = {} as never;
    const got = await pickZipHandle({ showSaveFilePicker: async (o: unknown) => ((seen = o), handle) });
    expect(got).toBe(handle);
    expect(seen).toMatchObject({ suggestedName: "image-forge.zip", types: [{ accept: { "application/zip": [".zip"] } }] });
  });
});
