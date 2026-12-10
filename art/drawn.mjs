// The three scenes that are drawn directly (not painted with brush strokes): a maths notebook, a steel workshop and a
// green terminal. Everything is deterministic (the seeded `rng` only) and drawn on a 1600 x 1000 logical canvas that is
// scaled to the real size, so any size gives the same picture. Plain 2D canvas calls only: tested in Node with a
// recording context, painted in Chromium by scripts/paint-backgrounds.mjs.
import { VARIANTS, rng } from "./base.mjs";

export const DRAWN_SCENES = ["notebook", "workshop", "terminal"];
const W = 1600;
const H = 1000;
const TAU = Math.PI * 2;
const ORANGE = "#e8714a";

// ---------------- Notebook: graph paper, ink curves, formulas, an orange stripe ----------------
function drawNotebook(g, variant, r) {
  g.fillStyle = "#f3f2ee";
  g.fillRect(0, 0, W, H);
  g.lineWidth = 1;
  for (let x = 0; x <= W; x += 40) {
    g.strokeStyle = x % 200 ? "#dcdad2" : "#c4c1b5";
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, H);
    g.stroke();
  }
  for (let y = 0; y <= H; y += 40) {
    g.strokeStyle = y % 200 ? "#dcdad2" : "#c4c1b5";
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  const axisX = variant === 1 ? 1000 : 520;
  const axisY = variant === 1 ? 700 : 360;
  g.strokeStyle = "#111";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, axisY);
  g.lineTo(W, axisY);
  g.moveTo(axisX, 0);
  g.lineTo(axisX, H);
  g.stroke();
  // the curve: a sine in the first variant, a bell curve with a cosine in the second
  g.lineWidth = 9;
  g.strokeStyle = "#161616";
  g.beginPath();
  for (let x = 0; x <= W; x += 8) {
    const y = variant === 1 ? 160 + Math.sin(x / 95) * 70 : axisY - 260 * Math.exp(-(((x - axisX) / 260) ** 2)) + Math.cos(x / 70) * 14;
    if (x) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
  g.stroke();
  // histogram
  const bx = variant === 1 ? 40 : 1040;
  for (let i = 0; i < 9; i++) {
    const h = 40 + Math.abs(Math.sin(i * (variant === 1 ? 0.8 : 1.3))) * 190;
    g.fillStyle = i % 3 ? "#2a2a2a" : "#9a9a9a";
    g.fillRect(bx + i * 52, H - h - 30, 40, h);
  }
  // unit circle with a radius
  const cx = variant === 1 ? 1340 : 260;
  const cy = variant === 1 ? 200 : 700;
  g.lineWidth = 5;
  g.strokeStyle = "#222";
  g.beginPath();
  g.arc(cx, cy, 95, 0, TAU);
  g.stroke();
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(cx + 95 * Math.cos(-0.7), cy + 95 * Math.sin(-0.7));
  g.stroke();
  // a logarithmic spiral
  const sx = variant === 1 ? 1330 : 1300;
  const sy = variant === 1 ? 760 : 240;
  g.lineWidth = 7;
  g.strokeStyle = "#161616";
  g.beginPath();
  for (let t = 0; t < 4 * TAU; t += 0.06) {
    const rr = 10 * 1.19 ** t;
    g.lineTo(sx + rr * Math.cos(t) * 0.6, sy + rr * Math.sin(t) * 0.6);
  }
  g.stroke();
  // formulas, faint
  const F = ["e^{iπ}+1=0", "a²+b²=c²", "φ=(1+√5)/2", "∑ 1/n! = e", "∫ f(x)dx", "V−E+F=2", "∇·E=ρ/ε₀", "sin²x+cos²x=1", "lim (1+1/n)ⁿ", "det(A−λI)=0"];
  g.font = "italic 34px Georgia, serif";
  for (let i = 0; i < 22; i++) {
    g.fillStyle = `rgba(30,30,30,${(0.1 + r() * 0.2).toFixed(3)})`;
    g.fillText(F[(i + variant) % F.length], r() * W * 0.9, 60 + r() * (H - 100));
  }
  // the orange stripe with the attention formula, and a few big symbols
  const stripeY = variant === 1 ? 452 : 150;
  g.fillStyle = ORANGE;
  g.fillRect(190, stripeY, 560, 72);
  g.fillStyle = "#fff";
  g.font = "italic 40px Georgia, serif";
  g.fillText("softmax( QKᵀ / √d ) V", 240, stripeY + 50);
  g.font = "bold 120px Georgia, serif";
  g.fillStyle = "#111";
  g.fillText("π", variant === 1 ? 1160 : 140, variant === 1 ? 420 : 580);
  g.fillStyle = ORANGE;
  g.fillText("∞", variant === 1 ? 90 : 1380, variant === 1 ? 360 : 520);
  g.fillStyle = "#111";
  g.fillText("Σ", variant === 1 ? 1450 : 780, variant === 1 ? 560 : 900);
}

// ---------------- Workshop: gears of steel and copper over a dark plate, a conveyor belt ----------------
function gear(g, x, y, R, teeth, rot, orange) {
  const tr = R * 0.16;
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i * Math.PI) / teeth;
    const rr = i % 2 ? R - tr : R;
    const a2 = a + (Math.PI / teeth) * 0.5;
    g.lineTo(rr * Math.cos(a), rr * Math.sin(a));
    g.lineTo(rr * Math.cos(a2), rr * Math.sin(a2));
  }
  g.closePath();
  const gr = g.createLinearGradient(-R, -R, R, R);
  if (orange) {
    gr.addColorStop(0, "#ff9a64");
    gr.addColorStop(0.5, "#d9582b");
    gr.addColorStop(1, "#8f3414");
  } else {
    gr.addColorStop(0, "#f1f1f1");
    gr.addColorStop(0.45, "#8a8d92");
    gr.addColorStop(1, "#2a2c30");
  }
  g.fillStyle = gr;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = "rgba(0,0,0,0.5)";
  g.stroke();
  g.fillStyle = "#15161a";
  if (R > 90) {
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      g.arc(Math.cos((i * TAU) / 6) * R * 0.55, Math.sin((i * TAU) / 6) * R * 0.55, R * 0.14, 0, TAU);
      g.fill();
    }
  }
  g.beginPath();
  g.arc(0, 0, R * 0.2, 0, TAU);
  g.fillStyle = gr;
  g.fill();
  g.stroke();
  g.beginPath();
  g.arc(0, 0, R * 0.08, 0, TAU);
  g.fillStyle = "#111";
  g.fill();
  g.restore();
}

function drawWorkshop(g, variant, r) {
  const bg = g.createRadialGradient(W / 2, H / 2, 100, W / 2, H / 2, W * 0.7);
  bg.addColorStop(0, "#6f7378");
  bg.addColorStop(1, "#1d1f22");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const n = variant === 1 ? 24 : 28;
  for (let i = 0; i < n; i++) {
    const R = 50 + r() * 130;
    const orange = variant === 1 ? i % 7 === 3 : i % 5 === 1;
    g.globalAlpha = 0.9;
    gear(g, r() * W, r() * (H - 130), R, 8 + Math.floor(r() * 10), r() * TAU, orange);
  }
  g.globalAlpha = 1;
  // the conveyor belt: at the bottom in the first variant, along the top in the second
  const beltY = variant === 1 ? H - 80 : 0;
  g.fillStyle = "#17181b";
  g.fillRect(0, beltY, W, 80);
  for (let x = 0; x < W; x += 50) {
    g.fillStyle = "#8d9096";
    g.beginPath();
    g.arc(x + 25, beltY + 40, 7, 0, TAU);
    g.fill();
  }
  g.fillStyle = "rgba(0,0,0,0.2)";
  g.fillRect(0, 0, W, H);
}

// ---------------- Terminal: a tunnel of green frames, character rain, a command window ----------------
const GLYPHS = "{}[]()<>=/;:01$#@*&%+-_|\\ABCDEFabcdef0123456789";
function drawTerminal(g, variant, r) {
  g.fillStyle = "#020a06";
  g.fillRect(0, 0, W, H);
  g.font = "18px Consolas, monospace";
  const cols = Math.floor(W / 22);
  for (let i = 0; i < cols; i++) {
    const x = i * 22 + 2;
    const len = 6 + Math.floor(r() * 30);
    const top = Math.floor(r() * (H / 18));
    const inTunnel = variant === 1 && x > 420 && x < 1180;
    for (let k = 0; k < len; k++) {
      const fade = 1 - k / len;
      g.fillStyle = inTunnel ? `rgba(40,255,140,${(0.1 * fade).toFixed(3)})` : `rgba(40,255,140,${(0.7 * fade + 0.05).toFixed(3)})`;
      g.fillText(GLYPHS[Math.floor(r() * GLYPHS.length)], x, (top + k) * 18);
    }
  }
  g.strokeStyle = "#2dff8f";
  if (variant === 1) {
    for (let k = 0; k < 7; k++) {
      const p = k / 7;
      const s = 0.16 + p * p;
      g.globalAlpha = 0.1 + p * 0.5;
      g.lineWidth = 1 + p * 5;
      g.strokeRect(W / 2 - (W * s) / 2, H * 0.44 - (H * s) / 2, W * s, H * s);
    }
    g.globalAlpha = 1;
  }
  const lines = variant === 1
    ? ["$ image-forge --convert webp --quality 80", "✓ decode      png 4032×3024", "✓ resize      2048×1536", "✓ encode      webp 612 KB  (-71%)", "✓ runs on this device, nothing uploaded", "> convert --all█"]
    : ["$ ls ~/photos", "IMG_0412.jpg  IMG_0413.jpg  IMG_0414.heic", "$ image-forge --convert avif --quality 60 *", "✓ 3 files, 14.2 MB -> 2.9 MB", "$ _"];
  const wx = variant === 1 ? 40 : 520;
  const wy = variant === 1 ? H - 230 : 120;
  g.fillStyle = "rgba(0,14,8,0.78)";
  g.fillRect(wx, wy, 700, 170);
  g.lineWidth = 2;
  g.strokeStyle = "rgba(45,255,143,0.4)";
  g.strokeRect(wx, wy, 700, 170);
  g.font = "22px Consolas, monospace";
  lines.forEach((l, i) => {
    g.fillStyle = l.startsWith("✓") ? "#5dffa8" : l.startsWith(">") || l.endsWith("_") ? ORANGE : "#c9ffe0";
    g.fillText(l, wx + 24, wy + 36 + i * 26);
  });
}

const PAINTERS = { notebook: drawNotebook, workshop: drawWorkshop, terminal: drawTerminal };

/** Draws one of the directly drawn scenes on a `width` x `height` context (the 1600 x 1000 drawing is scaled). */
export function drawScene(g, scene, variant, width, height) {
  const paint = PAINTERS[scene];
  if (!paint) throw new Error(`unknown scene ${JSON.stringify(scene)}`);
  if (!Number.isInteger(variant) || variant < 1 || variant > VARIANTS) throw new Error(`variant must be 1..${VARIANTS}`);
  const r = rng(7919 * variant + 31 * DRAWN_SCENES.indexOf(scene) + 5);
  g.save();
  g.scale(width / W, height / H);
  paint(g, variant, r);
  g.restore();
}
