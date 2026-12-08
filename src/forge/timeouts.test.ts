import { describe, expect, it } from "vitest";
import { timeoutFor } from "./timeouts";

const MiB = 1024 * 1024;
describe("timeoutFor", () => {
  it.each([
    ["png", 1 * MiB, 60_000],
    ["webp", 20 * MiB, 60_000],
    ["webp", 20 * MiB + 1, 120_000],
    ["avif", 1 * MiB, 240_000],
    ["AVIF", 50 * MiB, 240_000],
    ["jpeg", 50 * MiB, 120_000],
  ])("%s %d => %d", (target, size, ms) => {
    expect(timeoutFor({ target, quality: 80 }, size)).toBe(ms);
  });
  it("never exceeds 300s", () => {
    expect(timeoutFor({ target: "avif", quality: 80 }, 500 * MiB)).toBeLessThanOrEqual(300_000);
  });
});
