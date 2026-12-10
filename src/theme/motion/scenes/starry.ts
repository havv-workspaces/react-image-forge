// Starry night: the stars breathe and two pale bands drift slowly across the sky.
import { clampSize, phase, seeded, sprite, TAU, type CreateScene, defaultMake } from "../types";

export const createScene: CreateScene = (g, width, height, make = defaultMake) => {
  let w = clampSize(width);
  let h = clampSize(height);
  const star = sprite(make, 64, 64, (c) => {
    const gr = c.createRadialGradient(32, 32, 1, 32, 32, 30);
    gr.addColorStop(0, "rgba(255,244,190,1)");
    gr.addColorStop(0.25, "rgba(242,194,48,0.65)");
    gr.addColorStop(1, "rgba(242,194,48,0)");
    c.fillStyle = gr;
    c.fillRect(0, 0, 64, 64);
  });
  const r = seeded(5);
  const stars = Array.from({ length: 16 }, () => ({ x: r(), y: r() * 0.55, size: 20 + r() * 40, offset: r() * TAU, period: 3000 + r() * 4000 }));

  return {
    resize(nw, nh) {
      w = clampSize(nw);
      h = clampSize(nh);
    },
    draw(t) {
      g.clearRect(0, 0, w, h);
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i]!;
        g.globalAlpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(phase(t, s.period) * TAU + s.offset));
        g.drawImage(star as unknown as CanvasImageSource, s.x * w - s.size / 2, s.y * h - s.size / 2, s.size, s.size);
      }
      g.globalAlpha = 0.5;
      g.lineWidth = 10;
      g.lineCap = "round";
      g.strokeStyle = "rgba(190,215,255,0.25)";
      for (let k = 0; k < 2; k++) {
        const drift = phase(t + k * 20000, 40000) * w * 1.4 - w * 0.2;
        g.beginPath();
        g.arc(drift, h * (0.22 + k * 0.1), h * (0.14 + k * 0.04), Math.PI * 1.1, Math.PI * 1.9);
        g.stroke();
      }
      g.globalAlpha = 1;
    },
  };
};
