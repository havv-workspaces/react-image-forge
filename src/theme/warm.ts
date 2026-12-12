// Before a theme switch sweeps in, the pictures of the scene about to be shown are fetched and decoded (at most a
// moment), so the sweep reveals them whole instead of a plain colour that pops into a picture afterwards.
import { availableVariants, backgroundUrls, loadManifest, type BackgroundManifest } from "./backgrounds";
import { catSrc } from "./catSrc";

export interface WarmDeps {
  load?: () => Promise<BackgroundManifest>;
  makeImage?: () => HTMLImageElement;
  /** How long a slow network may hold the switch (default 350 ms). */
  timeoutMs?: number;
}

/** Scenes whose pictures were all decoded: the next switch to one of them does not wait at all. */
const warmed = new Set<string>();
/** Images being decoded stay referenced until they settle, so a browser cannot drop them when the wait times out. */
const inFlight = new Set<HTMLImageElement>();

export function forgetWarmed(): void {
  warmed.clear();
}

async function decode(make: () => HTMLImageElement, first: string, fallback: string): Promise<boolean> {
  const tryOne = async (src: string) => {
    const img = make();
    inFlight.add(img);
    try {
      img.src = src;
      await img.decode();
      return true;
    } catch {
      return false;
    } finally {
      inFlight.delete(img);
    }
  };
  return (await tryOne(first)) || (await tryOne(fallback)); // AVIF first (what the page asks for), WebP where it cannot be read
}

/** Resolves when every variant of `theme` is decoded or after `timeoutMs`, whichever is first. Never rejects. */
export async function warmPictures(theme: string, deps: WarmDeps = {}): Promise<void> {
  if (warmed.has(theme)) return;
  const { load = loadManifest, makeImage = () => new Image(), timeoutMs = 350 } = deps;
  const work = (async () => {
    const manifest = await load();
    const urls = availableVariants(manifest, theme).flatMap((n) => {
      const u = backgroundUrls(manifest, theme, n);
      return u ? [u] : [];
    });
    // the scene's big cat is part of what the sweep reveals: decoded too, but a cat that fails does not keep the scene unwarmed
    const cat = (async () => {
      const img = makeImage();
      inFlight.add(img);
      try {
        img.src = catSrc(theme);
        await img.decode();
      } catch {
        /* the empty area just shows no cat for a moment */
      } finally {
        inFlight.delete(img);
      }
    })();
    const [results] = await Promise.all([Promise.all(urls.map((u) => decode(makeImage, u.avif, u.webp))), cat]);
    if (urls.length > 0 && results.every(Boolean)) warmed.add(theme);
  })().catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  await Promise.race([work, limit]);
  clearTimeout(timer);
}
