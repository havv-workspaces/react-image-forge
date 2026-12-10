// Painted backgrounds in the manner of three Van Gogh pictures, drawn with thousands of short, thick brush strokes
// that follow a flow field. Nothing here copies a painting: the layouts are made up. The module is plain ES
// (no DOM) except `paintScene`, so the field functions are tested in Node and the painting runs in Chromium
// when `scripts/paint-backgrounds.mjs` makes the images. The images are generated once and committed.

export const SCENES = { dark: "starry", light: "wheat", neutral: "cafe" };
export const VARIANTS = 4;

/** xorshift32 in [0, 1). */
export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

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
  { vort: [{ x: 0.3, y: 0.34, s: 1, k: 0.15 }, { x: 0.7, y: 0.18, s: 1, k: 0.13 }, { x: 0.5, y: 0.1, s: -1, k: 0.09 }], moon: { x: 0.8, y: 0.1 }, cyp: 0.24, spiral: { x: 0.3, y: 0.34 } },
  { vort: [{ x: 0.66, y: 0.32, s: -1, k: 0.16 }, { x: 0.36, y: 0.16, s: -1, k: 0.12 }, { x: 0.88, y: 0.12, s: 1, k: 0.09 }], moon: { x: 0.22, y: 0.12 }, cyp: 0.78, spiral: { x: 0.66, y: 0.32 } },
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

// ---- Wheatfield (light): a ringed sun, a swirling pale sky, a rolling field with cornflowers and sunflowers ----
const WHEAT = [
  { sun: { x: 0.78, y: 0.2 }, horizon: 0.52, tilt: -1.0, flowers: 5, flowerBand: [0.05, 0.55] },
  { sun: { x: 0.2, y: 0.18 }, horizon: 0.46, tilt: -0.6, flowers: 6, flowerBand: [0.45, 0.95] },
  { sun: { x: 0.5, y: 0.26 }, horizon: 0.58, tilt: -1.3, flowers: 4, flowerBand: [0.1, 0.9] },
  { sun: { x: 0.86, y: 0.3 }, horizon: 0.5, tilt: -0.85, flowers: 7, flowerBand: [0.05, 0.4] },
];

function wheat(variant, r) {
  const P = WHEAT[variant - 1];
  const sky1 = hex("#9fc3dd"), sky2 = hex("#d9e6c9"), cream = hex("#fbf0c4"), yel = hex("#f2c230"), ochre = hex("#d79a2b"), straw = hex("#e9c96a");
  const green = hex("#6f8f45"), cob = hex("#2d5ba8"), brown = hex("#7a4b1c");
  const flowers = Array.from({ length: P.flowers }, () => ({ x: P.flowerBand[0] + r() * (P.flowerBand[1] - P.flowerBand[0]), y: 0.74 + r() * 0.2, rr: 0.025 + r() * 0.015 }));
  return (x, y) => {
    const ds = Math.hypot(x - P.sun.x, (y - P.sun.y) * 1.6);
    const sr = 0.09;
    if (ds < sr) return { ang: Math.atan2(y - P.sun.y, x - P.sun.x) + 1.57, col: mix(yel, cream, r() * 0.6), j: 20, len: 9, w: 5 };
    if (ds < sr * 2.4) return { ang: Math.atan2(y - P.sun.y, x - P.sun.x) + 1.57, col: mix(cream, sky2, (ds / sr - 1) / 1.4), j: 18, len: 12, w: 4.5 };
    for (const f of flowers) {
      const d = Math.hypot(x - f.x, (y - f.y) * 1.6);
      if (d < f.rr * 0.45) return { ang: r() * 6.28, col: brown, j: 25, len: 5, w: 4 };
      if (d < f.rr) return { ang: Math.atan2(y - f.y, x - f.x), col: mix(yel, ochre, r() * 0.5), j: 25, len: 9, w: 4.5 };
    }
    const horizon = P.horizon + Math.sin(x * 7 + variant) * 0.02;
    if (y < horizon) {
      const a = Math.sin(x * 8 + y * 14 + variant) * 0.6 + Math.cos(y * 20) * 0.3;
      return { ang: a, col: mix(sky1, sky2, Math.min(1, y / horizon + (r() - 0.5) * 0.3)), j: 18, len: 15, w: 4.5 };
    }
    const wave = Math.sin(x * 14 + y * 20 + variant) * 0.5;
    const col = r() < 0.07 ? green : r() < 0.04 ? cob : mix(straw, ochre, r());
    return { ang: P.tilt + wave, col, j: 22, len: 15, w: 4.5 };
  };
}

// ---- Cafe terrace at night (neutral): lit awning and wall, a street in perspective, stars, dark houses ----
const CAFE = [
  { vp: { x: 0.78, y: 0.58 }, lamp: { x: 0.3, y: 0.45 }, door: 0.08, wins: 7, starBand: [0.5, 0.95] },
  { vp: { x: 0.7, y: 0.6 }, lamp: { x: 0.36, y: 0.5 }, door: 0.18, wins: 9, starBand: [0.4, 0.9] },
  { vp: { x: 0.84, y: 0.56 }, lamp: { x: 0.24, y: 0.42 }, door: 0.1, wins: 5, starBand: [0.55, 0.98] },
  { vp: { x: 0.74, y: 0.62 }, lamp: { x: 0.32, y: 0.55 }, door: 0.14, wins: 8, starBand: [0.45, 0.92] },
];

function cafe(variant, r) {
  const P = CAFE[variant - 1];
  const night = hex("#16366a"), deep = hex("#0b1d36"), star = hex("#fbeaa0"), halo = hex("#6f95c9"), wall = hex("#f2b23a"), awn = hex("#f6cf4f");
  const orange = hex("#e8833a"), lamp = hex("#fff1b0"), stone1 = hex("#d29350"), stone2 = hex("#3d5a7a"), dark = hex("#1d1b33"), violet = hex("#2e2f5c");
  const stars = Array.from({ length: 8 }, () => ({ x: P.starBand[0] + r() * (P.starBand[1] - P.starBand[0]), y: 0.04 + r() * 0.28, rr: 0.014 + r() * 0.012 }));
  const wins = Array.from({ length: P.wins }, () => ({ x: 0.74 + r() * 0.2, y: 0.38 + r() * 0.22, w: 0.018, h: 0.03 }));
  const n = (x, y) => Math.sin(x * 53 + Math.sin(y * 41)) * 0.5 + Math.sin(y * 67 + x * 13) * 0.5; // ragged painted edges
  const wallRight = 0.58;
  return (x, y) => {
    const top = 0.1 + (x / P.vp.x) * (P.vp.y - 0.1) * 0.55;
    const bottom = 0.34 + (x / P.vp.x) * (P.vp.y - 0.34) * 0.55;
    if (x < 0.62 + n(x, y) * 0.01 && y > top + n(y, x) * 0.008 && y < bottom + n(x, y) * 0.01) return { ang: Math.atan2(P.vp.y - 0.1, P.vp.x) * 0.6 + Math.sin(y * 40) * 0.15, col: mix(awn, wall, r() * 0.7), j: 25, len: 14, w: 5 };
    if (x < wallRight && y >= bottom && y < 0.72) {
      const glow = Math.max(0, 1 - Math.hypot(x - P.lamp.x, (y - P.lamp.y) * 1.4) * 2.4);
      if (x > P.door && x < P.door + 0.08 && y > 0.5) return { ang: Math.PI / 2, col: mix(hex("#5a3016"), dark, r()), j: 18, len: 10, w: 4.5 };
      return { ang: Math.PI / 2 + Math.sin(x * 30) * 0.25, col: mix(mix(orange, wall, r()), lamp, glow * 0.8), j: 28, len: 11, w: 4.5 };
    }
    if (y > 0.72 - (x > wallRight ? (x - wallRight) * 0.35 : 0)) {
      const warm = Math.max(0, 1 - Math.hypot(x - P.lamp.x, y - 0.72) * 1.7);
      const cell = Math.floor(x * 46) + Math.floor(y * 34);
      return { ang: cell % 2 ? 0.25 : -0.25, col: mix(stone2, stone1, warm * (0.55 + r() * 0.45)), j: 32, len: 6 + (y - 0.7) * 10, w: 4.5 + (y - 0.7) * 4 };
    }
    if (x > 0.64 && y > 0.3 + (x - 0.64) * 0.2) {
      for (const w of wins) if (x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h) return { ang: Math.PI / 2, col: mix(wall, lamp, r() * 0.5), j: 20, len: 6, w: 4 };
      return { ang: Math.PI / 2 + Math.sin(y * 25) * 0.2, col: mix(dark, violet, r()), j: 16, len: 12, w: 4.5 };
    }
    for (const s of stars) {
      const d = Math.hypot(x - s.x, (y - s.y) * 1.6);
      if (d < s.rr) return { ang: r() * 6.28, col: star, j: 20, len: 6, w: 4.5 };
      if (d < s.rr * 2.6) return { ang: Math.atan2(y - s.y, x - s.x) + 1.57, col: mix(star, halo, (d / s.rr - 1) / 1.6), j: 20, len: 8, w: 4 };
    }
    return { ang: Math.sin(x * 10 + y * 6 + variant) * 0.5 + 0.2, col: mix(deep, night, r()), j: 18, len: 14, w: 4.5 };
  };
}

const BUILDERS = { starry, wheat, cafe };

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
