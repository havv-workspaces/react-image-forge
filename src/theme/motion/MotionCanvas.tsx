import { createMotionLoop, type MotionLoop } from "@workspaces/shared";
import { useEffect, useRef } from "react";
import type { AppTheme } from "../themes";
import { canvasSize } from "./layer";
import { SCENE_LOADERS } from "./loaders";
import type { SceneDrawer } from "./types";

interface Props {
  theme: AppTheme;
  /** Heavy work is running: draw at the slow rate. */
  busy: boolean;
}

/**
 * The moving layer of the scene: one fixed canvas under the veil, one frame-limited loop (it stops by itself while the
 * tab is hidden, under reduced motion and Save-Data), and the code of the current scene loaded on demand.
 */
export function MotionCanvas({ theme, busy }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const loop = useRef<MotionLoop | null>(null);
  const scene = useRef<SceneDrawer | null>(null);

  // the loop and the canvas size: once
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const fit = () => {
      const s = canvasSize(window.innerWidth, window.innerHeight);
      if (c.width !== s.w || c.height !== s.h) {
        c.width = s.w;
        c.height = s.h;
        scene.current?.resize(s.w, s.h);
      }
    };
    fit();
    let pending = 0;
    const onResize = () => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(fit);
    };
    window.addEventListener("resize", onResize);
    const l = createMotionLoop({
      draw: (t, dt) => scene.current?.draw(t, dt),
      // a device too slow to animate: stop for good and leave the painted picture alone
      onGiveUp: () => {
        scene.current = null;
        c.getContext("2d")?.clearRect(0, 0, c.width, c.height);
      },
    });
    loop.current = l;
    l.start();
    return () => {
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(pending);
      l.destroy();
      loop.current = null;
      scene.current = null;
    };
  }, []);

  // the scene of the theme
  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    let alive = true;
    scene.current = null;
    g.clearRect(0, 0, c.width, c.height);
    SCENE_LOADERS[theme]()
      .then((m) => {
        if (!alive) return;
        scene.current = m.createScene(g, c.width, c.height);
        scene.current.resize(c.width, c.height); // the window may have been resized while the chunk loaded
      })
      .catch((e) => {
        // a chunk that cannot load (offline, first visit) leaves the painted picture alone, which is fine; say so in development
        if (import.meta.env.DEV) console.warn("motion scene failed", e);
      });
    return () => {
      alive = false;
    };
  }, [theme]);

  useEffect(() => {
    loop.current?.setSlow(busy);
  }, [busy]);

  return <canvas ref={ref} className="motion" aria-hidden="true" />;
}
