// The painted background of the current theme: which of the four pictures, where its files are, and how it reaches
// the page. Every file name comes from backgrounds.json, which is checked here, so a damaged or tampered manifest can
// only ever point at generated files under /backgrounds/ (never another path, scheme or CSS text).
import { readChoice, writeChoice } from "@workspaces/shared";
import type { AppTheme } from "./themes";

export const VARIANT_COUNT = 4;
const FILE = /^[a-z]+-[1-9]\.[0-9a-f]{8}\.(avif|webp)$/;

export interface BackgroundEntry {
  n: number;
  avif: string;
  webp: string;
}
export type BackgroundManifest = Record<string, BackgroundEntry[]>;
export interface BackgroundUrls {
  avif: string;
  webp: string;
}

const VARIANTS = ["1", "2", "3", "4"] as const;

const ALL: readonly number[] = [1, 2, 3, 4];

/** The stored variant if it is available, else a random available one (`random` gives [0, 1)). */
export function pickVariant(_theme: AppTheme, stored: number | null, random: () => number, available: readonly number[] = ALL): number {
  if (stored !== null && available.includes(stored)) return stored;
  if (available.length === 0) return 1;
  return available[Math.min(available.length - 1, Math.floor(random() * available.length))]!;
}

/** The next available variant after `current`, wrapping to the first; anything not in the list goes to the first. */
export function nextVariant(current: number, available: readonly number[] = ALL): number {
  const sorted = [...available].sort((a, b) => a - b);
  return sorted.find((n) => n > current) ?? sorted[0] ?? 1;
}

const THEME_KEYS = ["light", "dark", "neutral"] as const;
const MAX_PER_THEME = 8;

/**
 * Keeps only the three known themes (the result has no prototype, so a `__proto__` key in the file means nothing),
 * a bounded number of entries each, and only entries with a real variant number and plain generated file names.
 */
export function parseManifest(json: unknown): BackgroundManifest {
  const out: BackgroundManifest = Object.create(null);
  if (typeof json !== "object" || json === null || Array.isArray(json)) return out;
  const source = json as Record<string, unknown>;
  for (const theme of THEME_KEYS) {
    const list = Object.prototype.hasOwnProperty.call(source, theme) ? source[theme] : undefined;
    if (!Array.isArray(list)) continue;
    out[theme] = list.slice(0, MAX_PER_THEME).flatMap((e: unknown) => {
      const v = e as Partial<BackgroundEntry> | null;
      if (!v || !Number.isInteger(v.n) || v.n! < 1 || v.n! > VARIANT_COUNT || typeof v.avif !== "string" || typeof v.webp !== "string") return [];
      // plain generated names that belong to this theme and this variant
      const own = `${theme}-${v.n}.`;
      return FILE.test(v.avif) && FILE.test(v.webp) && v.avif.startsWith(own) && v.webp.startsWith(own) ? [{ n: v.n!, avif: v.avif, webp: v.webp }] : [];
    });
  }
  return out;
}

/** The variant numbers a theme really has, ascending. */
export function availableVariants(manifest: BackgroundManifest, theme: AppTheme): number[] {
  return (manifest[theme] ?? []).map((e) => e.n).sort((a, b) => a - b);
}

/**
 * A loader for backgrounds.json that fetches once and shares the answer, but forgets a failure (offline, 404) so a
 * later theme change or click tries again instead of keeping an empty manifest for the whole session.
 */
export function createManifestLoader(fetcher: typeof fetch = (...a) => fetch(...a)): () => Promise<BackgroundManifest> {
  let pending: Promise<BackgroundManifest> | null = null;
  return () => {
    if (pending) return pending;
    // every caller gets this wrapped promise, which never rejects; a failure also frees the slot so the next call retries
    const wrapped: Promise<BackgroundManifest> = fetcher("/backgrounds/backgrounds.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("manifest"))))
      .then(parseManifest)
      .catch(() => {
        if (pending === wrapped) pending = null;
        return parseManifest(null);
      });
    pending = wrapped;
    return wrapped;
  };
}

export function backgroundUrls(manifest: BackgroundManifest, theme: AppTheme, n: number): BackgroundUrls | null {
  const e = manifest[theme]?.find((x) => x.n === n);
  return e ? { avif: `/backgrounds/${e.avif}`, webp: `/backgrounds/${e.webp}` } : null;
}

export function loadVariant(theme: AppTheme): number | null {
  const v = readChoice(`bg:${theme}`, VARIANTS);
  return v === null ? null : Number(v);
}

export function saveVariant(theme: AppTheme, n: number): void {
  writeChoice(`bg:${theme}`, String(n));
}

/**
 * Sets (or, for null, clears) the picture: a `--bg-art` custom property that background.css layers over the theme
 * colour. Set through the style object, which the page's CSP allows (it only blocks inline style attributes).
 */
export function applyBackground(urls: BackgroundUrls | null, n: number, root: HTMLElement = document.documentElement): void {
  if (!urls) {
    root.style.removeProperty("--bg-art");
    delete root.dataset.bg;
    return;
  }
  root.style.setProperty("--bg-art", `image-set(url("${urls.avif}") type("image/avif"), url("${urls.webp}") type("image/webp"))`);
  root.dataset.bg = String(n);
}
