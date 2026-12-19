import type { DeviceFacts } from "./capability";

type NavigatorEx = Navigator & { gpu?: GPU; userAgentData?: { mobile?: boolean } };

/**
 * Reads what this browser can do. The adapter name is shown on the page only: it is never sent anywhere
 * (it would help fingerprint a visitor), and nothing else here leaves the device either.
 */
export async function collectDeviceFacts(): Promise<DeviceFacts> {
  const nav = navigator as NavigatorEx;
  const isMobile = nav.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent);
  const facts: DeviceFacts = { hasWebGpu: false, isMobile, crossOriginIsolated: globalThis.crossOriginIsolated === true };

  try {
    const adapter = (await nav.gpu?.requestAdapter({ powerPreference: "high-performance" })) ?? null;
    if (adapter) {
      facts.hasWebGpu = true;
      facts.adapter = { vendor: adapter.info?.vendor ?? "", architecture: adapter.info?.architecture ?? "" };
      facts.limits = { maxBufferSize: adapter.limits.maxBufferSize, maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize };
    }
  } catch {
    // A blocked or broken WebGPU is the same as none.
  }
  try {
    const e = await navigator.storage?.estimate();
    if (e?.quota !== undefined) facts.storage = { quota: e.quota, usage: e.usage ?? 0 };
  } catch {
    // Storage figures are optional.
  }
  return facts;
}
