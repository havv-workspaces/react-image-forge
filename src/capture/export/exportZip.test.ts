import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { exportFileName, zipExport } from "./exportZip";

describe("exportFileName", () => {
  it("is stable, sortable and filesystem safe", () => {
    expect(exportFileName("ecommerce-8", 0, { azimuthDeg: 0, elevationDeg: 15 })).toBe("ecommerce-8-01-az000-el15.png");
    expect(exportFileName("ecommerce-8", 7, { azimuthDeg: 315, elevationDeg: 15 })).toBe("ecommerce-8-08-az315-el15.png");
    expect(exportFileName("square-2000", 0, { azimuthDeg: 12.4, elevationDeg: 9.6 })).toBe("square-2000-01-az012-el10.png");
  });
});

describe("zipExport", () => {
  const png = (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, n]);

  it("keeps the camera order and the exact bytes", async () => {
    const frames = [0, 45, 90].map((az, i) => ({ preset: "ecommerce-8" as const, index: i, camera: { azimuthDeg: az, elevationDeg: 15 }, bytes: png(i) }));
    const blob = await zipExport(frames);
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    expect(Object.keys(files)).toEqual(["ecommerce-8-01-az000-el15.png", "ecommerce-8-02-az045-el15.png", "ecommerce-8-03-az090-el15.png"]);
    expect([...files["ecommerce-8-02-az045-el15.png"]!]).toEqual([...png(1)]);
    expect(blob.type).toBe("application/zip");
  });

  it("rejects an empty export", async () => {
    await expect(zipExport([])).rejects.toThrow("nothing_to_export");
  });
});
