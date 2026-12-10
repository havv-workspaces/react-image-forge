import { useCallback, useEffect, useRef } from "react";
import { applyBackground, availableVariants, backgroundUrls, createManifestLoader, loadVariant, nextVariant, pickVariant, saveVariant } from "./backgrounds";
import type { AppTheme } from "./themes";

/** One loader for the page: the manifest is fetched once, after the first paint, and a failure is retried later. */
const loadManifest = createManifestLoader();

/** Keeps the page's painted background in step with the theme; `change` shows the next picture and remembers it. */
export function useBackground(theme: AppTheme): { change: () => void } {
  const current = useRef(1);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => {
    let alive = true;
    void loadManifest().then((m) => {
      if (!alive) return;
      const n = pickVariant(theme, loadVariant(theme), Math.random, availableVariants(m, theme));
      current.current = n;
      applyBackground(backgroundUrls(m, theme, n), n);
    });
    return () => {
      alive = false;
    };
  }, [theme]);

  const change = useCallback(() => {
    void loadManifest().then((m) => {
      if (themeRef.current !== theme) return; // the theme changed while the manifest was loading: this click is stale
      const n = nextVariant(current.current, availableVariants(m, theme));
      current.current = n;
      saveVariant(theme, n);
      applyBackground(backgroundUrls(m, theme, n), n);
    });
  }, [theme]);

  return { change };
}
