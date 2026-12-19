// Can this device run 3D Capture's Fast mode? Pure logic, so it is tested without a browser.
// The thresholds are provisional: spike S1 only measured one machine (RTX 5060, Edge on Windows).

export const MIB = 2 ** 20;
export const GIB = 2 ** 30;

export interface DeviceFacts {
  hasWebGpu: boolean;
  adapter?: { vendor: string; architecture: string };
  limits?: { maxBufferSize: number; maxStorageBufferBindingSize: number };
  /** Phones: Fast is switched off in phase 1 (large models risk a killed tab). */
  isMobile: boolean;
  crossOriginIsolated: boolean;
  /** Absent when the browser does not say. */
  storage?: { quota: number; usage: number };
}

export type FastState = "ready" | "limited" | "blocked";
export type Reason = "no_webgpu" | "mobile" | "small_binding" | "low_storage" | "not_isolated";
export interface DeviceVerdict {
  fast: FastState;
  reasons: Reason[];
}

/** The decoder works through the grid in batches whose feature buffer is ~63 MB at the default batch. */
const MIN_BINDING = 64 * MIB;
/** Both models together are ~655 MB; keep headroom for the project itself. */
const MIN_FREE_STORAGE = 1.5 * GIB;

export function assessDevice(f: DeviceFacts): DeviceVerdict {
  if (!f.hasWebGpu) return { fast: "blocked", reasons: ["no_webgpu"] };
  if (f.isMobile) return { fast: "blocked", reasons: ["mobile"] };
  const reasons: Reason[] = [];
  if (f.limits && f.limits.maxStorageBufferBindingSize < MIN_BINDING) reasons.push("small_binding");
  if (f.storage && f.storage.quota - f.storage.usage < MIN_FREE_STORAGE) reasons.push("low_storage");
  if (!f.crossOriginIsolated) reasons.push("not_isolated");
  return { fast: reasons.length ? "limited" : "ready", reasons };
}

/** The grid the 3D shape is built on: 192 normally, 128 (about 3.4 times fewer points) when the GPU allows only small buffers. */
export function gridSizeFor(v: DeviceVerdict): number {
  return v.reasons.includes("small_binding") ? 128 : 192;
}

/** "1.5 GB" style text for a byte count (binary units, one decimal). */
export function formatBytes(n: number): string {
  if (n >= GIB) return `${(n / GIB).toFixed(1)} GB`;
  return `${Math.round(n / MIB)} MB`;
}
