// splat_cleanup: a trained splat set holds the object AND the background, plus floaters (small clumps that only
// fit one photo) and haze (nearly transparent splats). To export a PNG with a transparent background the set must be
// cut down to the object. Pure and deterministic; thresholds are a starting point to retune on real captures.
import type { Splats } from "./ply";

export interface Box {
  min: [number, number, number];
  max: [number, number, number];
}
export interface CleanupOptions {
  /** Keep only splats inside this box. */
  box?: Box;
  /** Drop splats whose opacity (0..1) is below this. Default 0.05. */
  minOpacity?: number;
  /** Drop splats whose largest axis (world units) is above this. Default: no limit. */
  maxScale?: number;
  /** Drop "needles": splats whose longest axis is more than this many times their middle one (a flat disc has two long axes and stays). Default: off. */
  maxAspect?: number;
  /** Cell size for the connected-parts step; 0 turns the step off. Default 0. */
  voxel?: number;
  /** A connected part smaller than this share of the biggest one is dropped. Default 0.05. */
  minComponentShare?: number;
}
export interface CleanupStats {
  input: number;
  outsideBox: number;
  lowOpacity: number;
  tooLarge: number;
  needles: number;
  detached: number;
  kept: number;
}

export function subset(s: Splats, indices: ArrayLike<number>): Splats {
  const n = indices.length;
  const R = s.restCount;
  const o: Splats = {
    count: n,
    position: new Float32Array(n * 3),
    scale: new Float32Array(n * 3),
    rotation: new Float32Array(n * 4),
    opacity: new Float32Array(n),
    dc: new Float32Array(n * 3),
    restCount: R,
    rest: new Float32Array(n * R),
  };
  for (let j = 0; j < n; j++) {
    const i = indices[j]!;
    o.position.set(s.position.subarray(i * 3, i * 3 + 3), j * 3);
    o.scale.set(s.scale.subarray(i * 3, i * 3 + 3), j * 3);
    o.rotation.set(s.rotation.subarray(i * 4, i * 4 + 4), j * 4);
    o.opacity[j] = s.opacity[i]!;
    o.dc.set(s.dc.subarray(i * 3, i * 3 + 3), j * 3);
    if (R) o.rest.set(s.rest.subarray(i * R, i * R + R), j * R);
  }
  return o;
}

const sigmoid = (v: number) => 1 / (1 + Math.exp(-v));

/** Splats of the largest voxel-connected parts (26-neighbour); returns the indices to keep. */
function connectedKeep(s: Splats, ids: number[], voxelIn: number, share: number): number[] {
  if (ids.length === 0) return ids;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const i of ids) for (let k = 0; k < 3; k++) {
    const p = s.position[i * 3 + k]!;
    if (p < lo[k]!) lo[k] = p;
    if (p > hi[k]!) hi[k] = p;
  }
  // 17 bits per axis keeps the cell key an exact integer.
  const extent = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
  const voxel = Math.max(voxelIn, extent / 100000);
  const B = 131072;
  const cell = new Map<number, number>(); // key -> cell index
  const owner = new Int32Array(ids.length);
  const parent: number[] = [];
  const size: number[] = [];
  const cellXYZ: number[] = [];
  ids.forEach((i, j) => {
    const x = Math.floor((s.position[i * 3]! - lo[0]!) / voxel) + 1;
    const y = Math.floor((s.position[i * 3 + 1]! - lo[1]!) / voxel) + 1;
    const z = Math.floor((s.position[i * 3 + 2]! - lo[2]!) / voxel) + 1;
    const key = (x * B + y) * B + z;
    let c = cell.get(key);
    if (c === undefined) {
      c = parent.length;
      cell.set(key, c);
      parent.push(c);
      size.push(0);
      cellXYZ.push(x, y, z);
    }
    owner[j] = c;
    size[c]!++;
  });
  const find = (a: number): number => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]!]!;
    return a;
  };
  for (let c = 0; c < parent.length; c++) {
    const x = cellXYZ[c * 3]!, y = cellXYZ[c * 3 + 1]!, z = cellXYZ[c * 3 + 2]!;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dy && !dz) continue;
      const n = cell.get(((x + dx) * B + (y + dy)) * B + (z + dz));
      if (n !== undefined) parent[find(c)] = find(n);
    }
  }
  const total = new Map<number, number>();
  for (let c = 0; c < parent.length; c++) {
    const r = find(c);
    total.set(r, (total.get(r) ?? 0) + size[c]!);
  }
  const biggest = Math.max(...total.values());
  return ids.filter((_, j) => total.get(find(owner[j]!))! >= biggest * share);
}

export function cleanupSplats(s: Splats, opt: CleanupOptions): { splats: Splats; stats: CleanupStats } {
  const minOpacity = opt.minOpacity ?? 0.05;
  const maxScale = opt.maxScale ?? Infinity;
  const stats: CleanupStats = { input: s.count, outsideBox: 0, lowOpacity: 0, tooLarge: 0, needles: 0, detached: 0, kept: 0 };
  let ids: number[] = [];
  for (let i = 0; i < s.count; i++) {
    const p = s.position;
    if (opt.box) {
      const { min, max } = opt.box;
      const out = [0, 1, 2].some((k) => p[i * 3 + k]! < min[k]! || p[i * 3 + k]! > max[k]!);
      if (out) { stats.outsideBox++; continue; }
    }
    if (sigmoid(s.opacity[i]!) < minOpacity) { stats.lowOpacity++; continue; }
    const a = s.scale[i * 3]!, b = s.scale[i * 3 + 1]!, c = s.scale[i * 3 + 2]!;
    const top = Math.max(a, b, c);
    if (Math.exp(top) > maxScale) { stats.tooLarge++; continue; }
    // scales are logs: the ratio of the longest to the middle axis is exp(longest - middle)
    if (opt.maxAspect !== undefined && top - (a + b + c - top - Math.min(a, b, c)) > Math.log(opt.maxAspect)) { stats.needles++; continue; }
    ids.push(i);
  }
  const voxel = opt.voxel ?? 0;
  const share = opt.minComponentShare ?? 0.05;
  if (voxel > 0 && share > 0) {
    const kept = connectedKeep(s, ids, voxel, share);
    stats.detached = ids.length - kept.length;
    ids = kept;
  }
  stats.kept = ids.length;
  return { splats: subset(s, ids), stats };
}

/**
 * A box around the bulk of the splats: each axis cut at its `trim` / `1 - trim` quantile (far outliers do not stretch
 * it), then padded by `margin` of its size. A stand-in until the box comes from the masks and the camera poses.
 */
export function autoBox(s: Splats, opt: { trim?: number; margin?: number } = {}): Box {
  const trim = opt.trim ?? 0.02;
  const margin = opt.margin ?? 0.05;
  const min: [number, number, number] = [0, 0, 0];
  const max: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const v = new Float32Array(s.count);
    for (let i = 0; i < s.count; i++) v[i] = s.position[i * 3 + k]!;
    v.sort();
    const lo = v[Math.floor(trim * (s.count - 1))] ?? 0;
    const hi = v[Math.ceil((1 - trim) * (s.count - 1))] ?? 0;
    const pad = (hi - lo) * margin;
    min[k] = lo - pad;
    max[k] = hi + pad;
  }
  return { min, max };
}

/** Starting options for "clean up this splat" when nothing else (masks, poses) says where the object is. */
export function autoCleanupOptions(s: Splats): CleanupOptions {
  const box = autoBox(s, { trim: 0.02, margin: 0.05 });
  const extent = Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]);
  return { box, minOpacity: 0.1, maxScale: extent * 0.15, maxAspect: 8, voxel: extent / 20, minComponentShare: 0.05 };
}
