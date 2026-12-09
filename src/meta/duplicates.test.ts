import { describe, expect, it } from "vitest";
import { DUPLICATE_MAX_DISTANCE, duplicateOf, hammingHex } from "./duplicates";

describe("hammingHex", () => {
  it("counts differing bits of two 16-digit hashes", () => {
    expect(hammingHex("0000000000000000", "0000000000000000")).toBe(0);
    expect(hammingHex("0000000000000000", "ffffffffffffffff")).toBe(64);
    expect(hammingHex("00000000000000ff", "0000000000000000")).toBe(8);
    expect(hammingHex("8000000000000001", "0000000000000000")).toBe(2);
  });
  it("is case-insensitive and rejects malformed hashes with the maximum distance", () => {
    expect(hammingHex("FF00000000000000", "ff00000000000000")).toBe(0);
    expect(hammingHex("xyz", "0000000000000000")).toBe(64);
    expect(hammingHex("", "")).toBe(64);
  });
});

describe("duplicateOf", () => {
  const hashes = new Map([
    ["a", "ffff000000000000"],
    ["b", "0000000000000000"],
    ["c", "ffff000000000003"],
    ["d", "ffff000000000000"],
  ]);
  it("names the earliest earlier row within the threshold", () => {
    expect(DUPLICATE_MAX_DISTANCE).toBe(6);
    expect(duplicateOf(["a", "b", "c", "d"], hashes, "c")).toBe("a");
    expect(duplicateOf(["a", "b", "c", "d"], hashes, "d")).toBe("a");
  });
  it("never points forward and ignores rows without a hash", () => {
    expect(duplicateOf(["a", "b", "c", "d"], hashes, "a")).toBeUndefined();
    expect(duplicateOf(["a", "b", "c", "d"], hashes, "b")).toBeUndefined();
    expect(duplicateOf(["x", "c"], hashes, "c")).toBeUndefined();
    expect(duplicateOf(["a", "c"], new Map([["c", "ffff000000000003"]]), "c")).toBeUndefined();
  });
});
