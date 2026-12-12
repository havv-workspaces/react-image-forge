// Workshop: gears turning and a conveyor belt of rivets; every gear is a sprite made once and only rotated.
import { clampSize, phase, seeded, sprite, TAU, type CreateScene, type SpriteCanvas, defaultMake } from "../types";

function gearSprite(make: Parameters<typeof sprite>[0], R: number, teeth: number, orange: boolean): SpriteCanvas {
  const size = Math.ceil(R * 2 + 6);
  return sprite(make, size, size, (c, sw, sh) => {
    c.translate(sw / 2, sh / 2);
    const tr = R * 0.16;
    c.beginPath();
    for (let i = 0; i < teeth * 2; i++) {
      const a = (i * Math.PI) / teeth;
      const rr = i % 2 ? R - tr : R;
      const a2 = a + (Math.PI / teeth) * 0.5;
      c.lineTo(rr * Math.cos(a), rr * Math.sin(a));
      c.lineTo(rr * Math.cos(a2), rr * Math.sin(a2));
    }
    c.closePath();
    const gr = c.createLinearGradient(-R, -R, R, R);
    if (orange) {
      gr.addColorStop(0, "#ff9a64");
      gr.addColorStop(0.5, "#d9582b");
      gr.addColorStop(1, "#8f3414");
    } else {
      gr.addColorStop(0, "#f1f1f1");
      gr.addColorStop(0.45, "#8a8d92");
      gr.addColorStop(1, "#2a2c30");
    }
    c.fillStyle = gr;
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = "rgba(0,0,0,0.5)";
    c.stroke();
    c.fillStyle = "#15161a";
    for (let i = 0; i < 6; i++) {
      c.beginPath();
      c.arc(Math.cos((i * TAU) / 6) * R * 0.55, Math.sin((i * TAU) / 6) * R * 0.55, R * 0.14, 0, TAU);
      c.fill();
    }
    c.beginPath();
    c.arc(0, 0, R * 0.2, 0, TAU);
    c.fillStyle = gr;
    c.fill();
    c.stroke();
  });
}

export const createScene: CreateScene = (g, width, height, make = defaultMake) => {
  let w = clampSize(width);
  let h = clampSize(height);
  const kinds = [gearSprite(make, 60, 10, false), gearSprite(make, 100, 12, false), gearSprite(make, 150, 14, true), gearSprite(make, 80, 11, true)];
  const radii = [60, 100, 150, 80];
  const rivet = sprite(make, 16, 16, (c) => {
    c.beginPath();
    c.arc(8, 8, 6, 0, TAU);
    c.fillStyle = "#8d9096";
    c.fill();
  });
  const r = seeded(23);
  const gears = Array.from({ length: 9 }, (_, i) => ({ kind: i % kinds.length, x: r(), y: r() * 0.85, dir: i % 2 ? 1 : -1, speed: 0.6 + r() * 0.8 }));

  return {
    resize(nw, nh) {
      w = clampSize(nw);
      h = clampSize(nh);
    },
    draw(t) {
      g.clearRect(0, 0, w, h);
      for (let i = 0; i < gears.length; i++) {
        const gr = gears[i]!;
        const R = radii[gr.kind]!;
        g.save();
        g.translate(gr.x * w, gr.y * h);
        g.rotate(phase(t, 60000 / gr.speed) * TAU * gr.dir);
        g.drawImage(kinds[gr.kind] as unknown as CanvasImageSource, -R - 3, -R - 3);
        g.restore();
      }
      // the belt: rivets slide to the right and wrap
      const shift = phase(t, 4000) * 50;
      for (let x = -50; x < w; x += 50) g.drawImage(rivet as unknown as CanvasImageSource, x + shift, h - 48);
    },
  };
};
