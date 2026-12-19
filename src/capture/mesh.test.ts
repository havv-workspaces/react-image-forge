import { describe, expect, it } from "vitest";
import { computeNormals, countParts, groundAndScale, removeSmallParts, toViewerFrame, type Mesh } from "./mesh";

/** An axis-aligned box made of 12 triangles, optionally shifted. */
function box(cx: number, cy: number, cz: number, h: number, firstVertex = 0): { pos: number[]; idx: number[] } {
  const c = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2], [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5]];
  return { pos: c.flatMap(([x, y, z]) => [cx + x! * h, cy + y! * h, cz + z! * h]), idx: f.flatMap((t) => t.map((i) => i + firstVertex)) };
}
const meshOf = (...boxes: { pos: number[]; idx: number[] }[]): Mesh => ({ positions: new Float32Array(boxes.flatMap((b) => b.pos)), indices: new Uint32Array(boxes.flatMap((b) => b.idx)) });

describe("removeSmallParts", () => {
  it("drops a floating speck and keeps the main body", () => {
    const big = box(0, 0, 0, 1);
    const speck = { pos: [10, 10, 10, 10.1, 10, 10, 10, 10.1, 10], idx: [8, 9, 10] }; // one floating triangle
    const out = removeSmallParts({ ...meshOf(big, speck), colors: new Float32Array(11 * 3).fill(0.5) }, 0.2);
    expect(out.positions.length / 3).toBe(8);
    expect(out.indices.length / 3).toBe(12);
    expect(out.colors!.length).toBe(8 * 3);
    expect(Math.max(...out.indices)).toBeLessThan(8); // renumbered
  });
  it("keeps two parts of comparable size", () => {
    const out = removeSmallParts(meshOf(box(0, 0, 0, 1), box(5, 0, 0, 1, 8)), 0.2);
    expect(out.positions.length / 3).toBe(16);
  });
  it("leaves an empty mesh empty", () => {
    expect(removeSmallParts({ positions: new Float32Array(0), indices: new Uint32Array(0) }, 0.2).indices).toHaveLength(0);
  });
});

describe("toViewerFrame", () => {
  it("turns TripoSR's frame (z up) into a y-up frame: (x, y, z) becomes (-y, z, -x)", () => {
    const m: Mesh = { positions: new Float32Array([0.1, 0.2, 0.3]), indices: new Uint32Array(0) };
    expect(Array.from(toViewerFrame(m).positions)).toEqual([expect.closeTo(-0.2), expect.closeTo(0.3), expect.closeTo(-0.1)]);
  });
  it("keeps the faces facing outwards (a rotation does not flip them)", () => {
    const m = meshOf(box(0, 0, 0, 1));
    const before = computeNormals(m), after = computeNormals(toViewerFrame(m));
    expect(after.length).toBe(before.length);
    // for a box centred on the origin the normal of every vertex points away from the centre
    const p = toViewerFrame(m).positions;
    for (let v = 0; v < p.length; v += 3) expect(after[v]! * p[v]! + after[v + 1]! * p[v + 1]! + after[v + 2]! * p[v + 2]!).toBeGreaterThan(0);
  });
});

describe("groundAndScale", () => {
  it("stands the object on y = 0, centres it on x and z and makes its largest side 1", () => {
    const { mesh, scale } = groundAndScale(meshOf(box(5, 7, -3, 2)));
    let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < mesh.positions.length; v += 3) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a]!, mesh.positions[v + a]!); max[a] = Math.max(max[a]!, mesh.positions[v + a]!); }
    expect(min[1]).toBeCloseTo(0, 5);
    expect((min[0]! + max[0]!) / 2).toBeCloseTo(0, 5);
    expect((min[2]! + max[2]!) / 2).toBeCloseTo(0, 5);
    expect(Math.max(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!)).toBeCloseTo(1, 5);
    expect(scale).toBeCloseTo(1 / 4, 5); // the box is 4 wide
  });
});

describe("computeNormals", () => {
  it("gives unit normals", () => {
    const n = computeNormals(meshOf(box(0, 0, 0, 1)));
    for (let v = 0; v < n.length; v += 3) expect(Math.hypot(n[v]!, n[v + 1]!, n[v + 2]!)).toBeCloseTo(1, 4);
  });
});

describe("countParts", () => {
  it("counts the separate pieces of a mesh", () => {
    expect(countParts(meshOf(box(0, 0, 0, 1)))).toBe(1);
    expect(countParts(meshOf(box(0, 0, 0, 1), box(5, 0, 0, 1, 8)))).toBe(2);
    expect(countParts({ positions: new Float32Array(0), indices: new Uint32Array(0) })).toBe(0);
  });
});
