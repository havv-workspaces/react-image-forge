import { describe, expect, it } from "vitest";
import { assessDevice, formatBytes, GIB, MIB, type DeviceFacts } from "./capability";

// Facts measured in spike S1 (RTX 5060, Edge on Windows, cross-origin isolated).
const S1_MACHINE: DeviceFacts = {
  hasWebGpu: true,
  adapter: { vendor: "nvidia", architecture: "blackwell" },
  limits: { maxBufferSize: 2 * GIB, maxStorageBufferBindingSize: 2 * GIB - 4 },
  isMobile: false,
  crossOriginIsolated: true,
  storage: { quota: 100 * GIB, usage: 2 * GIB },
};
const facts = (over: Partial<DeviceFacts>): DeviceFacts => ({ ...S1_MACHINE, ...over });

describe("assessDevice", () => {
  it("lets the machine the spike ran on use Fast", () => {
    expect(assessDevice(S1_MACHINE)).toEqual({ fast: "ready", reasons: [] });
  });
  it("blocks Fast without WebGPU, and says so first", () => {
    expect(assessDevice(facts({ hasWebGpu: false, adapter: undefined, limits: undefined }))).toEqual({ fast: "blocked", reasons: ["no_webgpu"] });
  });
  it("blocks Fast on a phone in phase 1 even though it has WebGPU", () => {
    expect(assessDevice(facts({ isMobile: true }))).toEqual({ fast: "blocked", reasons: ["mobile"] });
  });
  it("limits Fast when the storage binding is too small for the default batch", () => {
    expect(assessDevice(facts({ limits: { maxBufferSize: 2 * GIB, maxStorageBufferBindingSize: 32 * MIB } }))).toEqual({ fast: "limited", reasons: ["small_binding"] });
  });
  it("limits Fast when less than 1.5 GiB of storage is free (the models alone are ~655 MB)", () => {
    expect(assessDevice(facts({ storage: { quota: 3 * GIB, usage: 2 * GIB } }))).toEqual({ fast: "limited", reasons: ["low_storage"] });
  });
  it("limits Fast when the page is not cross-origin isolated", () => {
    expect(assessDevice(facts({ crossOriginIsolated: false }))).toEqual({ fast: "limited", reasons: ["not_isolated"] });
  });
  it("does not warn about storage when the browser does not say how much there is", () => {
    expect(assessDevice(facts({ storage: undefined })).reasons).toEqual([]);
  });
  it("lists every warning in a stable order", () => {
    const v = assessDevice(facts({ crossOriginIsolated: false, storage: { quota: 1 * GIB, usage: 0 }, limits: { maxBufferSize: GIB, maxStorageBufferBindingSize: 16 * MIB } }));
    expect(v).toEqual({ fast: "limited", reasons: ["small_binding", "low_storage", "not_isolated"] });
  });
  it("blocking reasons hide the warnings", () => {
    expect(assessDevice(facts({ isMobile: true, crossOriginIsolated: false })).reasons).toEqual(["mobile"]);
  });
});

describe("formatBytes", () => {
  it("shows gigabytes with one decimal and megabytes as whole numbers", () => {
    expect(formatBytes(1.5 * GIB)).toBe("1.5 GB");
    expect(formatBytes(2 * GIB - 4)).toBe("2.0 GB");
    expect(formatBytes(64 * MIB)).toBe("64 MB");
  });
});
