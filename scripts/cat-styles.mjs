// Draws the logo cat once in the style of each scene (not a recolour: a different way of drawing):
//   notebook: pen and ink (outline from edges, hatching for the dark fur, orange for the pads)
//   workshop: drawn procedurally as riveted plates (kept for reference; the app uses the owner's robot drawing instead,
//             art/cats/mun-robot.webp, through __robotCat)
//   starry:   thick brush strokes that follow the shape, in blues and yellows
//   terminal: characters of code, brighter where the fur is lighter
// The functions here run in a browser page (canvas); scripts/make-cat.mjs calls them in Edge and writes the images.
// Seeded random numbers only: the same cat comes out every time.

export const STYLES = ["notebook", "workshop", "starry", "terminal"];

/** The page-side code as a string, so it can be injected into Edge without a bundler. */
export const PAGE_CODE = String.raw`
(() => {
  const rng = (seed) => { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const css = (c) => "rgb(" + c.map((v) => Math.round(clamp(v, 0, 255))).join(",") + ")";

  /** Luminance (0..1), alpha (0..1) and a blurred luminance of the cut-out cat, N x N. */
  function analyse(img, N) {
    const d = img.data, L = new Float32Array(N * N), A = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) { A[i] = d[i * 4 + 3] / 255; L[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255; }
    return { L, A, N, d };
  }
  function blur(src, N, r) {
    const tmp = new Float32Array(N * N), out = new Float32Array(N * N), k = 2 * r + 1;
    for (let y = 0; y < N; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * N + clamp(x, 0, N - 1)]; for (let x = 0; x < N; x++) { tmp[y * N + x] = s / k; s += src[y * N + Math.min(N - 1, x + r + 1)] - src[y * N + Math.max(0, x - r)]; } }
    for (let x = 0; x < N; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[clamp(y, 0, N - 1) * N + x]; for (let y = 0; y < N; y++) { out[y * N + x] = s / k; s += tmp[Math.min(N - 1, y + r + 1) * N + x] - tmp[Math.max(0, y - r) * N + x]; } }
    return out;
  }
  const at = (a, N, x, y) => a[clamp(Math.round(y), 0, N - 1) * N + clamp(Math.round(x), 0, N - 1)];
  /** The drawing's own lines (outlines, face, whiskers, fur strokes): darker than their neighbourhood, or very dark. 0..1. */
  function lineArt(m, N) {
    const near = blur(m.L, N, Math.max(2, Math.round(N / 160))), out = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) out[i] = m.A[i] < 0.2 ? 0 : clamp(Math.max((near[i] - m.L[i] - 0.03) * 7, (0.2 - m.L[i]) * 5));
    return out;
  }
  /** Draws the line art on top of a canvas in one colour; strength scales the opacity. */
  function inkLines(canvas, lines, N, rgb, strength) {
    const g = canvas.getContext("2d"), layer = canvasOf(N), lg = layer.getContext("2d"), im = lg.createImageData(N, N);
    for (let i = 0; i < N * N; i++) { im.data[i * 4] = rgb[0]; im.data[i * 4 + 1] = rgb[1]; im.data[i * 4 + 2] = rgb[2]; im.data[i * 4 + 3] = Math.round(clamp(lines[i] * strength) * 255); }
    lg.putImageData(im, 0, 0);
    g.drawImage(layer, 0, 0);
  }
  function canvasOf(N) { const c = document.createElement("canvas"); c.width = c.height = N; return c; }
  function outlineEdges(m, N) { // silhouette + inner edges (Sobel on luminance, and on alpha)
    const E = new Float32Array(N * N);
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      const g = (a) => [-at(a, N, x - 1, y - 1) - 2 * at(a, N, x - 1, y) - at(a, N, x - 1, y + 1) + at(a, N, x + 1, y - 1) + 2 * at(a, N, x + 1, y) + at(a, N, x + 1, y + 1), -at(a, N, x - 1, y - 1) - 2 * at(a, N, x, y - 1) - at(a, N, x + 1, y - 1) + at(a, N, x - 1, y + 1) + 2 * at(a, N, x, y + 1) + at(a, N, x + 1, y + 1)];
      const gl = g(m.Ls), ga = g(m.A);
      E[y * N + x] = Math.min(1, Math.hypot(gl[0], gl[1]) * 1.4 + Math.hypot(ga[0], ga[1]) * 1.2);
    }
    return E;
  }

  // ---------- notebook: pen and ink ----------
  function notebook(m, N) {
    const out = canvasOf(N), g = out.getContext("2d"), im = g.createImageData(N, N), o = im.data;
    const E = outlineEdges({ Ls: m.A, A: m.A }, N), lines = lineArt(m, N), ink = [22, 22, 22], orange = hex("#e8714a"), sw = N / 256;
    const period = Math.max(6, Math.round(N / 48));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x; if (m.A[i] < 0.3) continue;
      let a = 0;
      const dark = 1 - m.Ls[i];
      if (lines[i] > 0.5) continue; // the drawing's own lines are added on top, unchanged
      // hatching: slanted lines where the fur is dark, a second set across them where it is very dark; wobble like a hand
      const wob = Math.sin(y * 0.09 + x * 0.03) * 1.6;
      if (dark > 0.45 && (((x + y + wob) % period + period) % period) < sw) a = Math.max(a, clamp((dark - 0.3) * 1.8));
      if (dark > 0.72 && (((x - y + wob) % period + period) % period) < sw) a = Math.max(a, 0.9);
      a = Math.max(a, clamp((E[i] - 0.1) * 3.2));
      const pad = m.d[i * 4] > 170 && m.d[i * 4] > m.d[i * 4 + 1] + 25;
      const c = pad ? orange : ink;
      if (pad) a = Math.max(a, 0.85);
      o[i * 4] = c[0]; o[i * 4 + 1] = c[1]; o[i * 4 + 2] = c[2]; o[i * 4 + 3] = Math.round(a * 255);
    }
    g.putImageData(im, 0, 0);
    // paper-white under the light fur so the sketch has a body on the paper
    const body = canvasOf(N), bg = body.getContext("2d"), bi = bg.createImageData(N, N);
    for (let i = 0; i < N * N; i++) { const a = m.A[i] > 0.5 ? 255 : 0; bi.data[i * 4] = 251; bi.data[i * 4 + 1] = 250; bi.data[i * 4 + 2] = 246; bi.data[i * 4 + 3] = a; }
    bg.putImageData(bi, 0, 0);
    const res = canvasOf(N), rg = res.getContext("2d"); rg.drawImage(body, 0, 0); rg.drawImage(out, 0, 0);
    inkLines(res, lines, N, ink, 1.15);
    return res;
  }

  // ---------- workshop: a mechanical cat: riveted steel plates, gears behind glass, copper joints ----------
  function gearPath(g, x, y, R, teeth, rot) {
    const tr = R * 0.18;
    g.beginPath();
    for (let k = 0; k < teeth * 2; k++) {
      const a = rot + (k * Math.PI) / teeth, rr = k % 2 ? R - tr : R, a2 = a + (Math.PI / teeth) * 0.55;
      g.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a)); g.lineTo(x + rr * Math.cos(a2), y + rr * Math.sin(a2));
    }
    g.closePath();
  }
  function gear(g, x, y, R, teeth, rot, copper) {
    gearPath(g, x, y, R, teeth, rot);
    const gr = g.createLinearGradient(x - R, y - R, x + R, y + R);
    if (copper) { gr.addColorStop(0, "#ffb27d"); gr.addColorStop(0.5, "#d9582b"); gr.addColorStop(1, "#6e260e"); }
    else { gr.addColorStop(0, "#f4f5f7"); gr.addColorStop(0.5, "#8d9198"); gr.addColorStop(1, "#2b2e33"); }
    g.fillStyle = gr; g.fill(); g.lineWidth = Math.max(1, R * 0.05); g.strokeStyle = "rgba(0,0,0,0.6)"; g.stroke();
    g.fillStyle = "#121316";
    const holes = R > 14 ? 5 : 0;
    for (let k = 0; k < holes; k++) { g.beginPath(); g.arc(x + Math.cos(rot + (k * 6.283) / holes) * R * 0.52, y + Math.sin(rot + (k * 6.283) / holes) * R * 0.52, R * 0.14, 0, 6.283); g.fill(); }
    g.beginPath(); g.arc(x, y, R * 0.2, 0, 6.283); g.fillStyle = gr; g.fill(); g.stroke();
    g.beginPath(); g.arc(x, y, R * 0.07, 0, 6.283); g.fillStyle = "#111"; g.fill();
  }
  function bolt(g, x, y, rr) {
    const gr = g.createRadialGradient(x - rr * 0.35, y - rr * 0.35, rr * 0.1, x, y, rr);
    gr.addColorStop(0, "#f6f7f9"); gr.addColorStop(0.55, "#8b9098"); gr.addColorStop(1, "#262930");
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, 6.283); g.fill();
    g.strokeStyle = "rgba(0,0,0,0.6)"; g.lineWidth = Math.max(1, rr * 0.28); g.stroke();
  }

  function workshop(m, N) {
    const out = canvasOf(N), g = out.getContext("2d"), im = g.createImageData(N, N), o = im.data;
    const H = blur(m.A, N, Math.max(2, Math.round(N / 90))), r = rng(9), lines = lineArt(m, N);
    const dark = hex("#1b1d21"), mid = hex("#767a82"), light = hex("#e9ebee"), copper = [hex("#7a2a10"), hex("#ffa36c")];
    // plates: the body is cut into panels around seeded points (nearest point wins); each panel has its own tone
    const seeds = [];
    for (let tries = 0; seeds.length < 15 && tries < 20000; tries++) { const x = r() * N, y = r() * N; if (at(m.A, N, x, y) > 0.9) seeds.push([x, y, 0.86 + r() * 0.26]); }
    if (seeds.length === 0) throw new Error("the cat has no solid area to cut into plates");
    const id = new Int8Array(N * N).fill(-1);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x; if (m.A[i] < 0.5) continue;
      let best = 0, bd = Infinity;
      for (let k = 0; k < seeds.length; k++) { const dx = x - seeds[k][0], dy = (y - seeds[k][1]) * 1.15, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = k; } }
      id[i] = best;
    }
    const seam = (x, y) => { const i = y * N + x, a = id[i]; return a >= 0 && ((x + 1 < N && id[i + 1] >= 0 && id[i + 1] !== a) || (y + 1 < N && id[i + N] >= 0 && id[i + N] !== a)); };
    const grain = new Float32Array(N); let gv = 0; for (let y = 0; y < N; y++) { gv = gv * 0.8 + (r() - 0.5) * 0.4; grain[y] = gv; }
    const sw = Math.max(1, Math.round(N / 256));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x; if (m.A[i] < 0.5) continue;
      const L = m.Ls[i];
      let c = L < 0.5 ? mix(dark, mid, L * 2) : mix(mid, light, (L - 0.5) * 2);
      const bevel = (at(H, N, x - 2, y - 2) - at(H, N, x + 2, y + 2)) * 2.6; // light from the top left
      const tone = seeds[id[i]][2];
      let s = tone * (1 + bevel * 0.9 + grain[y] * 0.16);
      // seams between plates: a dark groove with a bright lip above it
      let onSeam = false, lip = false;
      for (let d = 0; d <= sw && !onSeam; d++) if (x - d >= 0 && seam(x - d, y) || y - d >= 0 && seam(x, y - d)) onSeam = true;
      if (!onSeam) for (let d = 1; d <= sw + 1 && !lip; d++) if (x + d < N && y + d < N && seam(x + d, y + d)) lip = true;
      if (onSeam) s *= 0.38; else if (lip) s *= 1.35;
      c = c.map((v) => v * s + bevel * 36);
      if (m.d[i * 4] > 170 && m.d[i * 4] > m.d[i * 4 + 1] + 25) c = mix(copper[0], copper[1], clamp(L * 1.2)).map((v) => v * (1 + bevel * 0.6));
      o[i * 4] = clamp(c[0], 0, 255); o[i * 4 + 1] = clamp(c[1], 0, 255); o[i * 4 + 2] = clamp(c[2], 0, 255); o[i * 4 + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    inkLines(out, lines, N, [14, 15, 18], 0.95); // the drawing engraved in the plates
    // the outline as a darker welded edge
    const ol = canvasOf(N), og = ol.getContext("2d"), oi = og.createImageData(N, N), E = outlineEdges({ Ls: m.A, A: m.A }, N);
    for (let i = 0; i < N * N; i++) { oi.data[i * 4] = 16; oi.data[i * 4 + 1] = 18; oi.data[i * 4 + 2] = 22; oi.data[i * 4 + 3] = m.A[i] > 0.3 && E[i] > 0.35 ? 255 : 0; }
    og.putImageData(oi, 0, 0); g.drawImage(ol, 0, 0);

    // windows in the dark fur: a round porthole showing the gears inside
    const D = new Float32Array(N * N); for (let i = 0; i < N * N; i++) D[i] = m.A[i] > 0.6 && m.L[i] < 0.45 ? 1 : 0;
    const Db = blur(D, N, Math.round(N / 18)), wins = [], R = N * 0.09;
    for (let tries = 0; tries < 2; tries++) {
      let best = -1, bx = 0, by = 0;
      for (let y = 0; y < N; y += 4) for (let x = 0; x < N; x += 4) { const v = Db[y * N + x]; if (v > best && wins.every((w) => Math.hypot(w[0] - x, w[1] - y) > R * 3.2)) { best = v; bx = x; by = y; } }
      if (best > 0.92) wins.push([bx, by]);
    }
    wins.forEach(([wx, wy], k) => {
      g.save(); g.beginPath(); g.arc(wx, wy, R, 0, 6.283); g.clip();
      const back = g.createRadialGradient(wx, wy, R * 0.1, wx, wy, R); back.addColorStop(0, "#2a2c31"); back.addColorStop(1, "#08090b");
      g.fillStyle = back; g.fillRect(wx - R, wy - R, R * 2, R * 2);
      gear(g, wx - R * 0.28, wy - R * 0.12, R * 0.56, 12, 0.2 + k, k === 0);
      gear(g, wx + R * 0.5, wy + R * 0.36, R * 0.4, 9, 0.5 + k, k !== 0);
      gear(g, wx + R * 0.38, wy - R * 0.55, R * 0.27, 8, 0.1, false);
      // glass: a pale reflection across the top
      const glass = g.createLinearGradient(wx - R, wy - R, wx + R, wy + R); glass.addColorStop(0, "rgba(255,255,255,0.28)"); glass.addColorStop(0.45, "rgba(255,255,255,0.04)"); glass.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = glass; g.fillRect(wx - R, wy - R, R * 2, R * 2);
      g.restore();
      // the brass-and-steel rim with its bolts
      g.lineWidth = R * 0.2; const rim = g.createLinearGradient(wx - R, wy - R, wx + R, wy + R); rim.addColorStop(0, "#eef0f3"); rim.addColorStop(0.5, "#8a8e95"); rim.addColorStop(1, "#2a2d32");
      g.strokeStyle = rim; g.beginPath(); g.arc(wx, wy, R * 1.08, 0, 6.283); g.stroke();
      for (let b = 0; b < 8; b++) { const a = (b * 6.283) / 8 + 0.2; bolt(g, wx + Math.cos(a) * R * 1.08, wy + Math.sin(a) * R * 1.08, N / 150); }
    });

    // rivets along the seams between plates and a few along the outline
    const pts = [], gap = N / 13;
    for (let y = 2; y < N - 2; y += 3) for (let x = 2; x < N - 2; x += 3) {
      if (!seam(x, y) || at(m.A, N, x, y) < 0.9 || at(lines, N, x, y) > 0.4) continue;
      if (wins.some(([wx, wy]) => Math.hypot(wx - x, wy - y) < R * 1.4)) continue;
      if (pts.some((p) => Math.hypot(p[0] - x, p[1] - y) < gap)) continue;
      pts.push([x, y]);
    }
    for (const [px, py] of pts) { bolt(g, px - N / 90, py, N / 110); bolt(g, px + N / 90, py, N / 110); }
    // copper joints at the front elbow and the back ankle: positions picked for this drawing (the logo cat), as
    // fractions of the square, so they hold at every size
    for (const [fx, fy] of [[0.6, 0.335], [0.81, 0.715]]) gear(g, fx * N, fy * N, N / 34, 10, 0.3, true);
    return out;
  }

  // ---------- starry night: thick brush strokes following the shape ----------
  function starry(m, N) {
    const r = rng(5), canvas = canvasOf(N), g = canvas.getContext("2d"), Lb = blur(m.Ls, N, Math.max(3, Math.round(N / 60)));
    const pal = [ [hex("#0d1f4f"), hex("#1d3f9b")], [hex("#2457a6"), hex("#3f7fd0")], [hex("#7fa6d9"), hex("#c4daf2")], [hex("#f6e7a6"), hex("#f2c230")] ];
    const color = (L) => { const k = clamp(L * 4, 0, 3.999), band = Math.floor(k); return mix(pal[band][0], pal[band][1], r()); };
    const sc = N / 384;
    const lines = lineArt(m, N), detail = blur(lines, N, Math.max(2, Math.round(N / 64)));
    function pass(step, len, wid, where) {
      for (let py = 0; py < N; py += step) for (let px = 0; px < N; px += step) {
        const x = px + (r() - 0.5) * step, y = py + (r() - 0.5) * step;
        if (at(m.A, N, x, y) < 0.5 || !where(at(detail, N, x, y))) continue;
        const gx = at(Lb, N, x + 2, y) - at(Lb, N, x - 2, y), gy = at(Lb, N, x, y + 2) - at(Lb, N, x, y - 2);
        // strokes run along the contours of the fur (perpendicular to the brightness gradient), with a swirl where it is flat
        const flat = Math.hypot(gx, gy) < 0.01;
        const ang = flat ? Math.sin(x * 0.03) + Math.cos(y * 0.04) : Math.atan2(gy, gx) + Math.PI / 2;
        const l = len * (0.8 + r() * 0.5), w = wid * (0.8 + r() * 0.4);
        g.strokeStyle = css(color(at(m.Ls, N, x, y)).map((v) => v + (r() - 0.5) * 22));
        g.lineWidth = w; g.lineCap = "round"; g.beginPath();
        const dx = Math.cos(ang) * l / 2, dy = Math.sin(ang) * l / 2;
        g.moveTo(x - dx, y - dy); g.quadraticCurveTo(x + Math.cos(ang + 1.57) * w * 0.5, y + Math.sin(ang + 1.57) * w * 0.5, x + dx, y + dy); g.stroke();
      }
    }
    pass(6 * sc, 19 * sc, 8 * sc, () => true); // the body of the fur
    pass(4 * sc, 11 * sc, 5 * sc, () => true);
    pass(2.5 * sc, 6 * sc, 2.6 * sc, (d) => d > 0.12); // finer strokes where the drawing has detail (face, paws, patches)
    // keep only the cat, with a rough edge, and a dark blue contour in strokes
    const mask = canvasOf(N), mg = mask.getContext("2d"), mi = mg.createImageData(N, N);
    for (let i = 0; i < N * N; i++) { mi.data[i * 4 + 3] = m.A[i] > 0.45 ? 255 : 0; }
    mg.putImageData(mi, 0, 0);
    g.globalCompositeOperation = "destination-in"; g.drawImage(mask, 0, 0); g.globalCompositeOperation = "source-over";
    inkLines(canvas, lines, N, hex("#071238"), 1.1); // the drawing's own lines, painted over in dark blue
    const E = outlineEdges({ Ls: m.A, A: m.A }, N); // the silhouette, in short strokes
    for (let y = 2; y < N - 2; y += 2) for (let x = 2; x < N - 2; x += 2) {
      if (E[y * N + x] < 0.38 || m.A[y * N + x] < 0.2) continue;
      g.strokeStyle = css(mix(hex("#071238"), hex("#16307a"), r())); g.lineWidth = 3.6 * sc; g.lineCap = "round";
      const gx = at(m.Ls, N, x + 1, y) - at(m.Ls, N, x - 1, y), gy = at(m.Ls, N, x, y + 1) - at(m.Ls, N, x, y - 1);
      const a = Math.atan2(gy, gx) + Math.PI / 2 + (r() - 0.5) * 0.6;
      g.beginPath(); g.moveTo(x - Math.cos(a) * 3 * sc, y - Math.sin(a) * 3 * sc); g.lineTo(x + Math.cos(a) * 3 * sc, y + Math.sin(a) * 3 * sc); g.stroke();
    }
    return canvas;
  }

  // ---------- terminal: a phosphor screen: the cat in green at full resolution, scan lines, code characters glowing in it ----------
  function terminal(m, N) {
    const canvas = canvasOf(N), g = canvas.getContext("2d"), im = g.createImageData(N, N), o = im.data;
    const lines = lineArt(m, N), low = hex("#062a16"), high = hex("#7dffb8"), white = hex("#e6fff2");
    const scan = Math.max(3, Math.round(N / 170));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x; if (m.A[i] < 0.3) continue;
      let c = mix(low, high, Math.pow(m.L[i], 0.85));
      if (lines[i] > 0.4) c = mix(c, hex("#021209"), clamp(lines[i])); // the drawing's lines stay dark on the screen
      const k = y % scan === scan - 1 ? 0.55 : 1; // scan lines
      o[i * 4] = c[0] * k; o[i * 4 + 1] = c[1] * k; o[i * 4 + 2] = c[2] * k; o[i * 4 + 3] = Math.round(m.A[i] * 255);
    }
    g.putImageData(im, 0, 0);
    // fine code characters, lighter where the fur is light, added on top like text on the screen
    const ramp = ".,:;|/\\(){}[]#", r = rng(11), cw = Math.max(5, N / 96), ch = cw * 1.7;
    g.font = Math.round(ch * 0.95) + "px Consolas, 'Courier New', monospace"; g.textBaseline = "top";
    g.globalCompositeOperation = "lighter";
    for (let y = 0; y < N - ch; y += ch) for (let x = 0; x < N - cw; x += cw) {
      const L = at(m.L, N, x + cw / 2, y + ch / 2), A = at(m.A, N, x + cw / 2, y + ch / 2), ln = at(lines, N, x + cw / 2, y + ch / 2);
      if (A < 0.6 || ln > 0.35) continue;
      const k = clamp(L * 1.05 + (r() - 0.5) * 0.1);
      g.fillStyle = "rgba(" + white.join(",") + "," + (0.08 + k * 0.32).toFixed(3) + ")";
      g.fillText(ramp[Math.min(ramp.length - 1, Math.floor(k * ramp.length))], x, y);
    }
    g.globalCompositeOperation = "source-over";
    return canvas;
  }

  /**
   * The owner's robot cat (a drawing with a transparent background) made ready for the workshop: only the largest
   * connected shape is kept (a corner mark and stray dots go), the square is cropped to the cat, and the cyan lights
   * become the workshop's orange (same brightness, another hue). Returns a canvas of N x N.
   */
  window.__robotCat = (img, N) => {
    const W = img.naturalWidth, H = img.naturalHeight, c = canvasOf(Math.max(W, H)), g = c.getContext("2d", { willReadFrequently: true });
    c.width = W; c.height = H; g.drawImage(img, 0, 0);
    const im = g.getImageData(0, 0, W, H), d = im.data, lab = new Int32Array(W * H).fill(-1), sizes = [];
    for (let s0 = 0; s0 < W * H; s0++) {
      if (lab[s0] !== -1 || d[s0 * 4 + 3] < 20) continue;
      const id = sizes.length; let n = 0; const st = [s0]; lab[s0] = id;
      while (st.length) {
        const i = st.pop(); n++; const x = i % W, y = (i / W) | 0;
        for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && lab[j] === -1 && d[j * 4 + 3] >= 20) { lab[j] = id; st.push(j); }
      }
      sizes.push(n);
    }
    if (sizes.length === 0) throw new Error("the robot drawing has no visible pixels");
    const keep = sizes.indexOf(Math.max(...sizes));
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let i = 0; i < W * H; i++) {
      if (lab[i] !== keep) { d[i * 4 + 3] = 0; continue; }
      const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      const R = d[i * 4] / 255, G = d[i * 4 + 1] / 255, B = d[i * 4 + 2] / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), sat = mx ? (mx - mn) / mx : 0;
      let h = 0;
      if (mx !== mn) { h = mx === R ? ((G - B) / (mx - mn)) % 6 : mx === G ? (B - R) / (mx - mn) + 2 : (R - G) / (mx - mn) + 4; h *= 60; if (h < 0) h += 360; }
      if (h >= 165 && h <= 215 && sat > 0.22 && mx > 0.25) {
        const nh = 22, ns = Math.min(1, sat * 1.05), cc = mx * ns, xx = cc * (1 - Math.abs(((nh / 60) % 2) - 1)), m0 = mx - cc;
        d[i * 4] = (cc + m0) * 255; d[i * 4 + 1] = (xx + m0) * 255; d[i * 4 + 2] = m0 * 255;
      }
    }
    g.putImageData(im, 0, 0);
    const side = Math.ceil(Math.max(x1 - x0, y1 - y0) * 1.04), sx = Math.round((x0 + x1) / 2 - side / 2), sy = Math.round((y0 + y1) / 2 - side / 2);
    const out = canvasOf(N), og = out.getContext("2d"); og.imageSmoothingQuality = "high"; og.drawImage(c, sx, sy, side, side, 0, 0, N, N);
    return out;
  };

  window.__styleCat = (data, N, style) => {
    const m = analyse({ data }, N); m.Ls = blur(m.L, N, 1);
    const fns = { notebook, workshop, starry, terminal };
    return fns[style](m, N);
  };
})();
`;
