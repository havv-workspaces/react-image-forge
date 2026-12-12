// The painted backgrounds of the four scenes: the Starry night is made of thousands of short, thick brush strokes that
// follow a flow field (nothing copies a painting: the layouts are made up); the notebook, the workshop and the terminal
// are drawn directly (drawn.mjs). The module is plain ES (no DOM) except `paintScene`, so the field functions are
// tested in Node and the painting runs in Chromium when `scripts/paint-backgrounds.mjs` makes the images. The images
// are generated once and committed.
import { VARIANTS, rng } from "./base.mjs";
import { DRAWN_SCENES, drawScene } from "./drawn.mjs";

export { VARIANTS, rng, DRAWN_SCENES };

export const SCENES = { notebook: "notebook", workshop: "workshop", starry: "starry", terminal: "terminal" };
export const FLOW_SCENES = ["starry"];

const lerp = (a, b, t) => a + (b - a) * t;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** A swirl of the flow field around (x, y): turns the stroke direction by its position relative to the centre. */
function swirl(x, y, c) {
  const dx = x - c.x;
  const dy = (y - c.y) * 1.6;
  const d2 = dx * dx + dy * dy + 0.002;
  const f = Math.exp(-d2 / (c.k * c.k)) * 3;
  const d = Math.sqrt(d2);
  return { vx: (-dy * c.s * f) / d, vy: (dx * c.s * f) / d };
}

// ---- Starry night (dark): spiral sky, haloed stars, a crescent moon, a cypress, a village under hills ----
const STARRY = [
  { vort: [{ x: 0.42, y: 0.3, s: 1, k: 0.16 }, { x: 0.64, y: 0.22, s: -1, k: 0.12 }, { x: 0.18, y: 0.18, s: 1, k: 0.1 }], moon: { x: 0.88, y: 0.15 }, cyp: 0.14, spiral: { x: 0.42, y: 0.3 } },
  { vort: [{ x: 0.55, y: 0.26, s: -1, k: 0.17 }, { x: 0.3, y: 0.2, s: 1, k: 0.11 }, { x: 0.8, y: 0.3, s: 1, k: 0.09 }], moon: { x: 0.12, y: 0.16 }, cyp: 0.86, spiral: { x: 0.55, y: 0.26 } },
];

function starry(variant, r) {
  const P = STARRY[variant - 1];
  const navy = hex("#0d1f4f"), blue = hex("#2457a6"), light = hex("#7fa6d9"), yel = hex("#f3cf4a"), cream = hex("#f8e9a8");
  const dark = hex("#0a1226"), hill = hex("#1b3557"), green = hex("#22402c"), teal = hex("#2d5a6b");
  const stars = Array.from({ length: 9 }, () => ({ x: 0.08 + r() * 0.78, y: 0.05 + r() * 0.4, rr: 0.02 + r() * 0.03 }));
  const houses = Array.from({ length: 9 }, (_, i) => ({ x: 0.3 + i * 0.055 + r() * 0.02, y: 0.76 + r() * 0.07, w: 0.03 + r() * 0.015, h: 0.04 + r() * 0.02 }));
  const sign = P.cyp < 0.5 ? 1 : -1;
  return (x, y) => {
    // cypress: a flame shape on the left or right edge
    const cx = P.cyp + Math.sin(y * 18) * 0.008;
    const cw = 0.05 * Math.pow(Math.max(0, y - 0.12) / 0.88, 0.7);
    if (y > 0.12 && Math.abs(x - cx) < cw) return { ang: Math.PI / 2 + Math.sin(y * 30 + x * 40) * 0.5, col: mix(dark, green, r() * 0.6), j: 18, len: 16, w: 5 };
    const horizon = 0.64 + Math.sin(x * 7 + variant) * 0.035 + Math.sin(x * 19) * 0.01;
    if (y > horizon) {
      for (const h of houses) {
        if (x > h.x && x < h.x + h.w && y > h.y && y < h.y + h.h) {
          const win = (Math.floor(((x - h.x) / h.w) * 3) + Math.floor(((y - h.y) / h.h) * 2)) % 2 === 0 && r() < 0.55;
          return { ang: 0, col: win ? mix(yel, hex("#f7a531"), r()) : mix(dark, hex("#2c3a5c"), r()), j: 18, len: 6, w: 4 };
        }
        if (x > h.x - 0.004 && x < h.x + h.w + 0.004 && y > h.y - h.w * 0.45 && y < h.y && Math.abs(x - (h.x + h.w / 2)) < (y - (h.y - h.w * 0.45)) * 1.1) return { ang: 0, col: mix(hex("#3b2f4f"), dark, r()), j: 15, len: 6, w: 4 };
      }
      if (Math.abs(x - (0.5 + sign * 0.08)) < 0.006 && y > horizon - 0.12 && y < 0.82) return { ang: Math.PI / 2, col: dark, j: 10, len: 8, w: 3.5 };
      const depth = (y - horizon) / (1 - horizon);
      return { ang: Math.sin(x * 10 + y * 6) * 0.35, col: mix(mix(hill, teal, r() * 0.6), green, depth * 0.5 + r() * 0.2), j: 18, len: 13, w: 4.5 };
    }
    const dm = Math.hypot(x - P.moon.x, (y - P.moon.y) * 1.6);
    const mr = 0.06;
    if (dm < mr) return { ang: Math.atan2(y - P.moon.y, x - P.moon.x) + 1.57, col: mix(yel, hex("#f7a531"), r() * 0.5), j: 25, len: 9, w: 5 };
    if (dm < mr * 2.2) return { ang: Math.atan2(y - P.moon.y, x - P.moon.x) + 1.57, col: mix(cream, light, (dm / mr - 1) / 1.2), j: 20, len: 11, w: 4.5 };
    for (const s of stars) {
      const d = Math.hypot(x - s.x, (y - s.y) * 1.6);
      if (d < s.rr) return { ang: Math.atan2(y - s.y, x - s.x) + 1.57, col: mix(cream, yel, r()), j: 20, len: 8, w: 4.5 };
      if (d < s.rr * 1.9) return { ang: Math.atan2(y - s.y, x - s.x) + 1.57, col: mix(light, blue, r() * 0.5), j: 25, len: 10, w: 4 };
    }
    let vx = 1, vy = Math.sin(x * 6 + variant) * 0.25;
    for (const c of P.vort) {
      const v = swirl(x, y, c);
      vx += v.vx;
      vy += v.vy;
    }
    const dx0 = x - P.spiral.x, dy0 = (y - P.spiral.y) * 1.6, d0 = Math.hypot(dx0, dy0);
    const band = Math.sin(d0 * 46 - Math.atan2(dy0, dx0) * 2) * Math.exp(-d0 * 2.2) + Math.sin(x * 14 + y * 9) * 0.25;
    return { ang: Math.atan2(vy, vx), col: band > 0.45 ? mix(light, cream, r() * 0.5) : band > 0.15 ? mix(blue, light, r() * 0.6) : mix(navy, blue, r()), j: 22, len: 15, w: 4.5 };
  };
}

const BUILDERS = { starry };

/**
 * The stroke at (x, y), both 0..1: direction `ang` (radians), colour `col` (0..255 channels), colour jitter `j`,
 * stroke length `len` and width `w` (in px at a 900 px wide picture).
 */
export function sceneField(scene, variant, rand) {
  const build = BUILDERS[scene];
  if (!build) throw new Error(`unknown scene ${JSON.stringify(scene)}`);
  if (!Number.isInteger(variant) || variant < 1 || variant > VARIANTS) throw new Error(`variant must be 1..${VARIANTS}`);
  return build(variant, rand);
}

function strokeAt(g, x, y, ang, len, w, colour) {
  g.strokeStyle = colour;
  g.lineWidth = w;
  g.lineCap = "round";
  const dx = (Math.cos(ang) * len) / 2;
  const dy = (Math.sin(ang) * len) / 2;
  g.beginPath();
  g.moveTo(x - dx, y - dy);
  g.quadraticCurveTo(x + Math.cos(ang + 1.57) * w * 0.4, y + Math.sin(ang + 1.57) * w * 0.4, x + dx, y + dy);
  g.stroke();
}

const rgb = (c, j, r) => `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v + (r() - 0.5) * j)))).join(",")})`;

/** Paints the scene on a 2D canvas context of `width` x `height`: an under-painting, then two passes of strokes. */
export function paintScene(g, scene, variant, width, height) {
  if (DRAWN_SCENES.includes(scene)) return drawScene(g, scene, variant, width, height);
  const sceneIndex = Object.values(SCENES).indexOf(scene);
  const r = rng(1000 * variant + 97 * (sceneIndex + 1) + 13);
  const field = sceneField(scene, variant, r);
  const base = field(0.5, 0.5);
  g.fillStyle = rgb(base.col, 0, r);
  g.fillRect(0, 0, width, height);
  const scale = width / 900;
  for (const pass of [{ step: 7, k: 1.15 }, { step: 5, k: 0.85 }]) {
    const step = pass.step * scale;
    for (let py = 0; py < height; py += step) {
      for (let px = 0; px < width; px += step) {
        const x = (px + (r() - 0.5) * step) / width;
        const y = (py + (r() - 0.5) * step) / height;
        const f = field(x, y);
        strokeAt(g, x * width, y * height, f.ang + (r() - 0.5) * 0.25, f.len * scale * pass.k * (0.8 + r() * 0.5), f.w * scale * pass.k * (0.85 + r() * 0.3), rgb(f.col, f.j, r));
      }
    }
  }
}
