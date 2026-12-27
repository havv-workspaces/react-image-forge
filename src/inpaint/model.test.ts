import { describe, expect, it } from "vitest";
import { GROW } from "./crop";
import { fillPatch, paintPatch, type InpaintDeps } from "./model";

/** Nearest-neighbour stand-in for the browser's canvas resize. */
const resize: InpaintDeps["resize"] = (rgba, w, h, tw, th) => {
  const out = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) out.set(rgba.subarray((Math.floor((y * h) / th) * w + Math.floor((x * w) / tw)) * 4).subarray(0, 4), (y * tw + x) * 4);
  return out;
};

function setup(side: number) {
  const seen: Parameters<InpaintDeps["run"]>[0][] = [];
  const deps: InpaintDeps = {
    resize,
    run: async (inputs) => {
      seen.push(inputs);
      const out = new Float32Array(3 * 512 * 512);
      out.fill(200, 0, 512 * 512); // red 200, green and blue 0, on the model's 0..255 scale
      return out;
    },
  };
  const rgba = new Uint8ClampedArray(side * side * 4).fill(51);
  const hole = new Uint8Array(side * side);
  hole[0] = 1;
  return { deps, rgba, hole, seen };
}

describe("paintPatch", () => {
  it("gives the model RGB in 0..1 and a mask where 1 means remove", async () => {
    const t = setup(512);
    await paintPatch(t.deps, t.rgba, t.hole, 512);
    const [image, mask] = t.seen[0]!;
    expect(image!.dims).toEqual([1, 3, 512, 512]);
    expect(mask!.dims).toEqual([1, 1, 512, 512]);
    expect(image!.data[0]).toBeCloseTo(0.2);
    expect(mask!.data[0]).toBe(1);
    expect(mask!.data[1]).toBe(0);
  });
  it("reads the output on a 0..255 scale and returns a patch of the size it got", async () => {
    const t = setup(1024);
    const out = await paintPatch(t.deps, t.rgba, t.hole, 1024);
    expect(out.length).toBe(1024 * 1024 * 4);
    expect([...out.subarray(0, 4)]).toEqual([200, 0, 0, 255]);
    expect(t.seen[0]![1]!.data[0]).toBe(1); // the single hole pixel survives the shrink
  });
  it("gives a shrunk crop one cell of margin, so the object's colour does not bleed into the fill", async () => {
    const t = setup(1024);
    t.hole.fill(0);
    t.hole[100 * 1024 + 100] = 1; // cell (50, 50) of the model's 512
    await paintPatch(t.deps, t.rgba, t.hole, 1024);
    const mask = t.seen[0]![1]!.data;
    expect(mask[49 * 512 + 49]).toBe(1);
    expect(mask[51 * 512 + 51]).toBe(1);
    expect(mask[48 * 512 + 50]).toBe(0);
    expect(mask.reduce((a, b) => a + b, 0)).toBe(9);
  });
  it("refuses an output of the wrong size", async () => {
    const t = setup(512);
    t.deps.run = async () => new Float32Array(10);
    await expect(paintPatch(t.deps, t.rgba, t.hole, 512)).rejects.toThrow("ai_failed");
  });
});

describe("fillPatch", () => {
  it("grows the selection, paints it and keeps every other pixel", async () => {
    const t = setup(512);
    const selection = new Uint8Array(512 * 512);
    selection[256 * 512 + 256] = 1;
    const out = await fillPatch(t.deps, t.rgba, selection, 512);
    const at = (x: number) => [...out.subarray((256 * 512 + x) * 4, (256 * 512 + x) * 4 + 3)];
    expect(at(256)).toEqual([200, 0, 0]);
    expect(t.seen[0]![1]!.data[256 * 512 + 256 + GROW]).toBe(1);
    expect(at(256 + GROW + 1)).toEqual([51, 51, 51]);
    expect(selection.reduce((a, b) => a + b, 0)).toBe(1); // the caller's selection is left alone
  });
});
