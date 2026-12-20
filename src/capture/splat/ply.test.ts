import { describe, expect, it } from "vitest";
import { readSplatPly, writeSplatPly, type Splats } from "./ply";

function make(n: number, rest = 0): Splats {
  const s: Splats = {
    count: n,
    position: new Float32Array(n * 3),
    scale: new Float32Array(n * 3),
    rotation: new Float32Array(n * 4),
    opacity: new Float32Array(n),
    dc: new Float32Array(n * 3),
    restCount: rest,
    rest: new Float32Array(n * rest),
  };
  for (let i = 0; i < n; i++) {
    s.position.set([i, i * 2, -i], i * 3);
    s.scale.set([-3, -4, -5], i * 3);
    s.rotation.set([1, 0, 0, 0], i * 4);
    s.opacity[i] = 0.5 + i;
    s.dc.set([0.1 * i, 0.2, 0.3], i * 3);
    for (let r = 0; r < rest; r++) s.rest[i * rest + r] = i + r / 100;
  }
  return s;
}

describe("splat ply", () => {
  it("round-trips a splat set with and without spherical harmonics", () => {
    for (const rest of [0, 45]) {
      const s = make(5, rest);
      const back = readSplatPly(writeSplatPly(s));
      expect(back.count).toBe(5);
      expect(back.restCount).toBe(rest);
      expect([...back.position]).toEqual([...s.position]);
      expect([...back.opacity]).toEqual([...s.opacity]);
      expect([...back.scale]).toEqual([...s.scale]);
      expect([...back.rotation]).toEqual([...s.rotation]);
      expect([...back.dc]).toEqual([...s.dc]);
      expect([...back.rest]).toEqual([...s.rest]);
    }
  });

  it("writes the standard header other viewers expect", () => {
    const text = new TextDecoder().decode(writeSplatPly(make(2)).subarray(0, 600));
    expect(text.startsWith("ply\nformat binary_little_endian 1.0\nelement vertex 2\n")).toBe(true);
    expect(text).toContain("property float f_dc_0");
    expect(text).toContain("property float opacity");
    expect(text).toContain("property float rot_3");
    expect(text).toContain("end_header\n");
  });

  it("reads properties by name whatever their order, and skips unknown ones", () => {
    const header = [
      "ply", "format binary_little_endian 1.0", "element vertex 1",
      "property float opacity", "property float junk", "property float rot_0", "property float rot_1", "property float rot_2", "property float rot_3",
      "property float scale_0", "property float scale_1", "property float scale_2",
      "property float f_dc_0", "property float f_dc_1", "property float f_dc_2",
      "property float z", "property float y", "property float x", "end_header", "",
    ].join("\n");
    const h = new TextEncoder().encode(header);
    const body = new Float32Array([9, 99, 1, 0, 0, 0, -1, -2, -3, 0.1, 0.2, 0.3, 30, 20, 10]);
    const buf = new Uint8Array(h.length + body.byteLength);
    buf.set(h);
    buf.set(new Uint8Array(body.buffer), h.length);
    const s = readSplatPly(buf);
    expect([...s.position]).toEqual([10, 20, 30]);
    expect(s.opacity[0]).toBe(9);
    expect([...s.scale]).toEqual([-1, -2, -3]);
  });

  it("rejects text, ascii, truncated and oversized files with a closed code", () => {
    expect(() => readSplatPly(new TextEncoder().encode("not a ply"))).toThrow(/ply_invalid/);
    const ascii = new TextEncoder().encode("ply\nformat ascii 1.0\nelement vertex 1\nend_header\n");
    expect(() => readSplatPly(ascii)).toThrow(/ply_unsupported/);
    const good = writeSplatPly(make(3));
    expect(() => readSplatPly(good.subarray(0, good.length - 4))).toThrow(/ply_invalid/);
    const huge = new TextEncoder().encode("ply\nformat binary_little_endian 1.0\nelement vertex 999999999\nproperty float x\nend_header\n");
    expect(() => readSplatPly(huge)).toThrow(/ply_too_large/);
  });
});
