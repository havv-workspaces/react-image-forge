// Terminal: character rain (glyphs are blitted from an atlas, trails fade on an offscreen layer) and green frames
// that stream into the distance.
import { clampSize, phase, seeded, sprite, type CreateScene, type SpriteCanvas, defaultMake } from "../types";

const GLYPHS = "{}[]()<>=/;:01$#@*&%+-_|\\ABCDEFabcdef0123456789";
const CELL = 22;

export const createScene: CreateScene = (g, width, height, make = defaultMake) => {
  let w = clampSize(width);
  let h = clampSize(height);
  const atlas = sprite(make, GLYPHS.length * CELL, CELL, (c) => {
    c.font = "18px ui-monospace, Consolas, monospace";
    c.fillStyle = "#2dff8f";
    for (let i = 0; i < GLYPHS.length; i++) c.fillText(GLYPHS[i]!, i * CELL + 3, 17);
  });
  let trail: SpriteCanvas = make(w, h);
  let tg = trail.getContext("2d");
  const r = seeded(77);
  let cols = new Float32Array(0);
  let speeds = new Float32Array(0);
  const setup = () => {
    const n = Math.max(1, Math.floor(w / CELL));
    cols = Float32Array.from({ length: n }, () => r() * (h / CELL));
    speeds = Float32Array.from({ length: n }, () => 0.15 + r() * 0.35);
  };
  setup();

  return {
    resize(nw, nh) {
      const newW = clampSize(nw);
      const newH = clampSize(nh);
      if (newW === w && newH === h) return; // nothing changed: keep the layer and the columns
      const widthChanged = newW !== w;
      const old = trail;
      w = newW;
      h = newH;
      trail = make(w, h);
      tg = trail.getContext("2d");
      if (widthChanged) setup(); // a new number of columns
      else tg?.drawImage(old as unknown as CanvasImageSource, 0, 0); // only the height changed (a phone's address bar): the rain carries on
    },
    draw(_t, dt) {
      const step = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 100) / 33 : 1;
      if (tg) {
        // fade what is already there, then add this frame's glyph heads
        tg.globalCompositeOperation = "destination-out";
        tg.fillStyle = "rgba(0,0,0,0.14)";
        tg.fillRect(0, 0, w, h);
        tg.globalCompositeOperation = "source-over";
        const rows = h / CELL;
        for (let i = 0; i < cols.length; i++) {
          const from = Math.floor(cols[i]!);
          cols[i] = cols[i]! + speeds[i]! * step * 3;
          if (cols[i]! > rows + 2) {
            cols[i] = -r() * 8;
            continue;
          }
          // a glyph for every row crossed since the last frame (at most eight), so the trail has no gaps
          const to = Math.floor(cols[i]!);
          for (let row = Math.max(from + 1, to - 7); row <= to; row++) {
            const glyph = Math.floor(r() * GLYPHS.length);
            tg.drawImage(atlas as unknown as CanvasImageSource, glyph * CELL, 0, CELL, CELL, i * CELL, row * CELL, CELL, CELL);
          }
        }
      }
      g.clearRect(0, 0, w, h);
      g.globalAlpha = 1;
      g.drawImage(trail as unknown as CanvasImageSource, 0, 0);
      g.strokeStyle = "#2dff8f";
      for (let k = 0; k < 6; k++) {
        const p = (k + phase(_t, 4000)) / 6;
        const s = 0.12 + p * p * 0.9;
        g.globalAlpha = 0.08 + p * 0.4;
        g.lineWidth = 1 + p * 4;
        g.strokeRect(w / 2 - (w * s) / 2, h * 0.44 - (h * s) / 2, w * s, h * s);
      }
      g.globalAlpha = 1;
    },
  };
};
