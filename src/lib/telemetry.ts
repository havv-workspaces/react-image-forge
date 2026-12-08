/**
 * Anonymous, batched, best-effort usage counters.
 *
 * Privacy by construction:
 * - `record` accepts only format names from a fixed allow-list (case-insensitive,
 *   `jpg` -> `jpeg`, `tif` -> `tiff`). Anything else is dropped silently, so file
 *   names, MIME types, sizes or free text can never reach the queue or the wire.
 * - Each payload item has exactly the keys `src`, `dst`, `ok`.
 * - Do Not Track (`navigator.doNotTrack === "1"`) and Global Privacy Control
 *   (`navigator.globalPrivacyControl === true`) disable telemetry entirely:
 *   events are dropped and nothing is sent.
 * - The only network call is one `sendBeacon` POST per batch (<= 50 items,
 *   <= 8 KiB) to `/api/events`. Failures are swallowed and never retried.
 */

const FORMATS = new Set(["jpeg", "png", "webp", "avif", "gif", "bmp", "ico", "tiff", "tga", "qoi", "pnm", "svg"]);
const ALIASES: Record<string, string> = { jpg: "jpeg", tif: "tiff" };

const MAX_ITEMS_PER_REQUEST = 50;
const MAX_BODY_BYTES = 8192;
const MAX_QUEUE = 500;

function normalise(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const lower = name.toLowerCase();
  const canonical = Object.hasOwn(ALIASES, lower) ? ALIASES[lower]! : lower;
  return FORMATS.has(canonical) ? canonical : null;
}

function trackingAllowed(): boolean {
  const nav = (globalThis as unknown as { navigator?: Record<string, unknown> }).navigator;
  if (!nav) return true;
  if (nav.doNotTrack === "1") return false;
  if (nav.globalPrivacyControl === true) return false;
  return true;
}

function defaultSend(body: string): boolean {
  const nav = (globalThis as { navigator?: Navigator }).navigator;
  if (!nav || typeof nav.sendBeacon !== "function") return false;
  return nav.sendBeacon("/api/events", new Blob([body], { type: "text/plain" }));
}

interface Item {
  src: string;
  dst: string;
  ok: boolean;
}

export interface TelemetryOptions {
  threshold?: number;
  send?: (body: string) => boolean;
  enabled?: () => boolean;
}

export class Telemetry {
  private queue: Item[] = [];
  private readonly threshold: number;
  private readonly send: (body: string) => boolean;
  private readonly enabled: () => boolean;
  /** Overridable in tests only. */
  private maxBodyBytes = MAX_BODY_BYTES;
  private disposed = false;

  private readonly onPageHide = (): void => this.flush();
  private readonly onVisibility = (): void => {
    if ((globalThis as { document?: { visibilityState?: string } }).document?.visibilityState === "hidden") this.flush();
  };

  constructor(opts: TelemetryOptions = {}) {
    this.threshold = Math.max(1, opts.threshold ?? 20);
    this.send = opts.send ?? defaultSend;
    this.enabled = opts.enabled ?? (() => true);
    globalThis.addEventListener?.("pagehide", this.onPageHide);
    (globalThis as { document?: EventTarget }).document?.addEventListener("visibilitychange", this.onVisibility);
  }

  private allowed(): boolean {
    try {
      return this.enabled() && trackingAllowed();
    } catch {
      return false;
    }
  }

  record(src: string, dst: string, ok: boolean): void {
    if (this.disposed || !this.allowed()) return;
    const s = normalise(src);
    const d = normalise(dst);
    if (!s || !d) return;
    if (this.queue.length >= MAX_QUEUE) return;
    this.queue.push({ src: s, dst: d, ok: ok === true });
    if (this.queue.length >= this.threshold) this.flush();
  }

  flush(): void {
    const items = this.queue;
    this.queue = [];
    if (items.length === 0 || !this.allowed()) return;
    let i = 0;
    while (i < items.length) {
      let end = i + 1;
      let body = JSON.stringify(items.slice(i, end));
      while (end < items.length && end - i < MAX_ITEMS_PER_REQUEST) {
        const next = JSON.stringify(items.slice(i, end + 1));
        if (new TextEncoder().encode(next).length > this.maxBodyBytes) break;
        body = next;
        end++;
      }
      try {
        this.send(body);
      } catch {
        // best-effort: dropped, never retried
      }
      i = end;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.queue = [];
    globalThis.removeEventListener?.("pagehide", this.onPageHide);
    (globalThis as { document?: EventTarget }).document?.removeEventListener("visibilitychange", this.onVisibility);
  }
}
