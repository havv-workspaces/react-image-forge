// Notebook: a curve drawn slowly across the page by an orange pen, and formulas that fade in and out.
import { clampSize, phase, seeded, sprite, TAU, type CreateScene, defaultMake } from "../types";

const FORMULAS = ["e^{iπ}+1=0", "a²+b²=c²", "φ=(1+√5)/2", "∑ 1/n! = e", "∫ f(x)dx", "V−E+F=2", "sin²x+cos²x=1", "det(A−λI)=0"];
const STEP = 14; // px between points of the curve: a bounded number of segments per frame

export const createScene: CreateScene = (g, width, height, make = defaultMake) => {
  let w = clampSize(width);
  let h = clampSize(height);
  const r = seeded(11);
  const labels = FORMULAS.map((text) => ({
    img: sprite(make, 280, 44, (c) => {
      c.font = "italic 28px Georgia, serif";
      c.fillStyle = "#1d1c19";
      c.fillText(text, 4, 32);
    }),
    x: r(),
    y: 0.1 + r() * 0.8,
    offset: r() * 6,
  }));
  const curveY = (x: number) => h * 0.2 + Math.sin(x / (w * 0.06)) * h * 0.07;

  return {
    resize(nw, nh) {
      w = clampSize(nw);
      h = clampSize(nh);
    },
    draw(t) {
      g.clearRect(0, 0, w, h);
      for (let i = 0; i < labels.length; i++) {
        const l = labels[i]!;
        g.globalAlpha = 0.25 + 0.75 * Math.max(0, Math.sin(phase(t, 9000) * TAU + l.offset)) ** 2;
        g.drawImage(l.img as unknown as CanvasImageSource, l.x * Math.max(0, w - 280), l.y * h);
      }
      g.globalAlpha = 1;
      // the pen draws the curve from the left edge to p * width, then starts again
      const p = phase(t, 12000);
      const end = p * w;
      g.beginPath();
      g.moveTo(0, curveY(0));
      for (let x = STEP; x < end; x += STEP) g.lineTo(x, curveY(x));
      g.lineTo(end, curveY(end)); // the line ends exactly under the pen
      g.lineWidth = 5;
      g.lineJoin = "round";
      g.strokeStyle = "#161616";
      g.stroke();
      g.beginPath();
      g.arc(end, curveY(end), 7, 0, TAU);
      g.fillStyle = "#e8714a";
      g.fill();
    },
  };
};
