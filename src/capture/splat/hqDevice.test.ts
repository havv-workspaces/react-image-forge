import { describe, expect, it } from "vitest";
import { GIB, MIB, type DeviceFacts } from "../capability";
import { assessHq, estimateHqSeconds } from "./hqDevice";

// The machine every number in the high-quality build was measured on: RTX 5060, Edge on Windows, cross-origin isolated.
const MEASURED: DeviceFacts = {
  hasWebGpu: true,
  adapter: { vendor: "nvidia", architecture: "blackwell" },
  limits: { maxBufferSize: 2 * GIB, maxStorageBufferBindingSize: 2 * GIB - 4 },
  isMobile: false,
  crossOriginIsolated: true,
  storage: { quota: 100 * GIB, usage: 2 * GIB },
};
const facts = (over: Partial<DeviceFacts>): DeviceFacts => ({ ...MEASURED, ...over });

describe("estimateHqSeconds", () => {
  it("is what was measured on the RTX 5060: 73 frames took 54 s to solve and 29 s (draft) or 160 s (better) to train", () => {
    expect(estimateHqSeconds(73, "draft")).toBeGreaterThan(75);
    expect(estimateHqSeconds(73, "draft")).toBeLessThan(95);
    expect(estimateHqSeconds(73, "high")).toBeGreaterThan(190);
    expect(estimateHqSeconds(73, "high")).toBeLessThan(230);
  });
  it("grows with the number of frames and is rounded to 5 seconds", () => {
    expect(estimateHqSeconds(100, "draft")).toBeGreaterThan(estimateHqSeconds(40, "draft"));
    expect(estimateHqSeconds(73, "draft") % 5).toBe(0);
  });
  it("copes with nonsense counts", () => {
    expect(Number.isFinite(estimateHqSeconds(NaN, "draft"))).toBe(true);
    expect(estimateHqSeconds(-3, "draft")).toBe(estimateHqSeconds(0, "draft"));
  });
});

describe("assessHq", () => {
  it("is ready on the machine it was measured on, with the estimate", () => {
    const v = assessHq(MEASURED, 73, "draft");
    expect(v.level).toBe("ready");
    expect(v.reasons).toEqual([]);
    expect(v.estimateSeconds).toBe(estimateHqSeconds(73, "draft"));
  });
  it("is blocked without WebGPU, and on a phone", () => {
    expect(assessHq(facts({ hasWebGpu: false, adapter: undefined, limits: undefined }), 73, "draft")).toMatchObject({ level: "blocked", reasons: ["no_webgpu"] });
    expect(assessHq(facts({ isMobile: true }), 73, "draft")).toMatchObject({ level: "blocked", reasons: ["mobile"] });
  });
  it("is limited when the GPU allows only small buffers", () => {
    expect(assessHq(facts({ limits: { maxBufferSize: 128 * MIB, maxStorageBufferBindingSize: 128 * MIB } }), 73, "draft")).toMatchObject({ level: "limited", reasons: ["small_buffer"] });
    expect(assessHq(facts({ limits: { maxBufferSize: 2 * GIB, maxStorageBufferBindingSize: 64 * MIB } }), 73, "draft").reasons).toEqual(["small_buffer"]);
  });
  it("is limited when under 300 MiB of storage is free (the saved steps of a build take up to ~100 MB)", () => {
    expect(assessHq(facts({ storage: { quota: 1 * GIB, usage: 800 * MIB } }), 73, "draft")).toMatchObject({ level: "limited", reasons: ["low_storage"] });
    expect(assessHq(facts({ storage: undefined }), 73, "draft").reasons).toEqual([]);
  });
  it("is limited when the page is not cross-origin isolated", () => {
    expect(assessHq(facts({ crossOriginIsolated: false }), 73, "draft")).toMatchObject({ level: "limited", reasons: ["not_isolated"] });
  });
  it("lists every warning in a stable order", () => {
    const v = assessHq(facts({ crossOriginIsolated: false, storage: { quota: 100 * MIB, usage: 0 }, limits: { maxBufferSize: 64 * MIB, maxStorageBufferBindingSize: 16 * MIB } }), 73, "high");
    expect(v.reasons).toEqual(["small_buffer", "low_storage", "not_isolated"]);
  });
  it("does not warn about the limits when the browser did not say what they are", () => {
    expect(assessHq(facts({ limits: undefined }), 73, "draft").reasons).toEqual([]);
  });
});
