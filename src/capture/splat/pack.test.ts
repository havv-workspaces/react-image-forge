import { describe, expect, it } from "vitest";
import { packValue, unpackValue } from "./pack";

const round = (v: unknown) => unpackValue(packValue(v));

describe("packValue / unpackValue", () => {
  it("round-trips plain data: numbers, strings, booleans, null, nested arrays and objects", () => {
    const v = { a: 1, b: "two", c: [true, null, { d: -0.5, e: [1, [2, [3]]] }], f: 1e300, g: NaN };
    const out = round(v) as typeof v;
    expect(out.a).toBe(1);
    expect(out.c).toEqual([true, null, { d: -0.5, e: [1, [2, [3]]] }]);
    expect(out.f).toBe(1e300);
    expect(Number.isNaN(out.g)).toBe(true);
  });
  it("round-trips typed arrays exactly, with their type, even at odd offsets of a bigger buffer", () => {
    const big = new Float32Array([9, 1.5, -2.25, 3e-8, 9]);
    const f32 = big.subarray(1, 4);
    const out = round({ f32, u8: Uint8Array.of(1, 2, 3), i32: Int32Array.of(-1, 2), f64: Float64Array.of(Math.PI), u16: Uint16Array.of(65535), u32: Uint32Array.of(4294967295) }) as Record<string, ArrayBufferView>;
    expect(out.f32).toBeInstanceOf(Float32Array);
    expect([...(out.f32 as Float32Array)]).toEqual([1.5, -2.25, Math.fround(3e-8)]);
    expect(out.u8).toBeInstanceOf(Uint8Array);
    expect(out.i32).toBeInstanceOf(Int32Array);
    expect((out.f64 as Float64Array)[0]).toBe(Math.PI);
    expect((out.u16 as Uint16Array)[0]).toBe(65535);
    expect((out.u32 as Uint32Array)[0]).toBe(4294967295);
  });
  it("leaves out undefined fields and keeps empty arrays and empty typed arrays", () => {
    const out = round({ a: undefined, b: [], c: new Float32Array(0) }) as Record<string, unknown>;
    expect("a" in out).toBe(false);
    expect(out.b).toEqual([]);
    expect(out.c).toBeInstanceOf(Float32Array);
  });
  it("round-trips Maps and Sets", () => {
    const out = round({ m: new Map<number, unknown>([[1, "a"], [2, { x: Float32Array.of(1) }]]), s: new Set([3, 4]) }) as { m: Map<number, unknown>; s: Set<number> };
    expect(out.m.get(1)).toBe("a");
    expect((out.m.get(2) as { x: Float32Array }).x[0]).toBe(1);
    expect([...out.s]).toEqual([3, 4]);
  });
  it("handles a top-level typed array and a top-level number", () => {
    expect([...(round(Uint8Array.of(7, 8)) as Uint8Array)]).toEqual([7, 8]);
    expect(round(42)).toBe(42);
  });
  it("refuses what it cannot keep (functions, symbols, class instances, cycles) with a fixed code", () => {
    expect(() => packValue({ f: () => 1 })).toThrow("pack_unsupported");
    expect(() => packValue({ s: Symbol("x") })).toThrow("pack_unsupported");
    expect(() => packValue({ d: new Date() })).toThrow("pack_unsupported");
    const cyc: Record<string, unknown> = {};
    cyc.self = cyc;
    expect(() => packValue(cyc)).toThrow("pack_unsupported");
  });
  it("refuses damaged or foreign bytes with a fixed code instead of a crash or a huge allocation", () => {
    const good = packValue({ a: Float32Array.of(1, 2, 3) });
    expect(() => unpackValue(good.subarray(0, good.length - 3))).toThrow("pack_corrupt");
    expect(() => unpackValue(new Uint8Array([1, 2, 3, 4]))).toThrow("pack_corrupt");
    expect(() => unpackValue(new Uint8Array(0))).toThrow("pack_corrupt");
    const evil = good.slice();
    new DataView(evil.buffer).setUint32(8, 0xffffffff, true); // header length that does not fit
    expect(() => unpackValue(evil)).toThrow("pack_corrupt");
  });
});
