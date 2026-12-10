import { describe, expect, it } from "vitest";
import { MAX_TARGET_ENCODES, searchTarget } from "./target";

/** Size grows with quality: 100 bytes per quality step. */
const linear = (q: number) => ({ size: q * 100, q });

async function run(sizeAt: (q: number) => { size: number; q: number }, target: number) {
  const calls: number[] = [];
  const r = await searchTarget(async (q) => {
    calls.push(q);
    return sizeAt(q);
  }, (v) => v.size, target);
  if (!r) throw new Error("expected a result");
  return { r, calls };
}

describe("searchTarget", () => {
  it("returns the highest quality that fits", async () => {
    const { r } = await run(linear, 5050);
    expect(r.reached).toBe(true);
    expect(r.quality).toBe(50);
    expect(r.value.size).toBe(5000);
  });

  it("never spends more than 8 encodes", async () => {
    for (const target of [100, 101, 2500, 5000, 9999, 10_000, 99_999]) {
      const { calls } = await run(linear, target);
      expect(calls.length).toBeLessThanOrEqual(MAX_TARGET_ENCODES);
    }
  });

  it("unreachable target returns the quality-1 result with reached=false", async () => {
    const { r, calls } = await run(linear, 50);
    expect(r.reached).toBe(false);
    expect(r.quality).toBe(1);
    expect(r.value.size).toBe(100);
    expect(calls.length).toBeLessThanOrEqual(MAX_TARGET_ENCODES);
  });

  it("everything fits: returns quality 100", async () => {
    const { r } = await run(linear, 1_000_000);
    expect(r).toMatchObject({ reached: true, quality: 100 });
  });

  it("a target of exactly the quality-100 size reaches 100", async () => {
    const { r } = await run(linear, 10_000);
    expect(r).toMatchObject({ reached: true, quality: 100 });
  });

  it("propagates an encoder failure", async () => {
    await expect(
      searchTarget(async () => {
        throw new Error("encode_failed");
      }, () => 0, 10),
    ).rejects.toThrow("encode_failed");
  });

  it("a null encode (encoder unavailable) yields null", async () => {
    expect(await searchTarget(async () => null, () => 0, 10)).toBeNull();
  });
});
