import { describe, expect, it } from "vitest";
import { render, type RenderRequest } from "./render";
import { DEFAULT_OPTIONS } from "./styles";

const picture = (width: number, height: number) => ({ rgba: new Uint8ClampedArray(width * height * 4).fill(128), width, height });
const plane = (width: number, height: number, v: number, channels = 1) => ({ data: new Float32Array(width * height * channels).fill(v), width, height });
const run = (req: Omit<RenderRequest, "options">) => render({ ...req, options: DEFAULT_OPTIONS });

describe("render", () => {
  it("draws the line model's plane as grey, stretched to the picture, with the picture's alpha", () => {
    const out = run({ style: "pen", ...picture(40, 30), planes: plane(32, 32, 1) });
    expect(out.length).toBe(40 * 30 * 4);
    expect([...out.subarray(0, 4)]).toEqual([255, 255, 255, 128]);
  });
  it("reads the portrait's CHW -1..1", () => {
    const data = new Float32Array(3 * 2 * 2).fill(-1, 0, 4).fill(0, 4, 8).fill(1, 8);
    const out = run({ style: "portrait", ...picture(2, 2), planes: { data, width: 2, height: 2 } });
    expect([...out.subarray(0, 4)]).toEqual([0, 128, 255, 128]);
  });
  it("reads the painter's HWC and stretches it to the picture", () => {
    const out = render({ style: "painter", ...picture(20, 10), planes: plane(16, 16, 1, 3), options: { ...DEFAULT_OPTIONS, paintingColours: true } });
    expect([...out.subarray(0, 4)]).toEqual([255, 255, 255, 128]);
  });
  it("colourises from the two planes, grey when they are zero", () => {
    const out = run({ style: "colour", ...picture(6, 6), planes: plane(4, 4, 0, 2) });
    expect(out[0]).toBe(out[1]);
    expect(out[0]).toBe(out[2]);
  });
  it("paints the code looks without planes, and every look keeps the size", () => {
    for (const style of ["oil", "watercolour", "pixel"] as const) expect(run({ style, ...picture(9, 7) }).length).toBe(9 * 7 * 4);
    for (const style of ["cartoon", "comic", "sketch"] as const) expect(run({ style, ...picture(9, 7), planes: plane(16, 16, 1) }).length).toBe(9 * 7 * 4);
  });
  it("refuses a model style without its planes", () => {
    expect(() => run({ style: "pen", ...picture(4, 4) })).toThrow("ai_failed");
  });
});

describe("painter colours", () => {
  const red = { rgba: Uint8ClampedArray.from([200, 30, 30, 255]), width: 1, height: 1 };
  const blue = { data: Float32Array.from([0.1, 0.2, 0.9]), width: 1, height: 1 };
  it("keeps the photo's colours unless the painting's are asked for", () => {
    const kept = render({ style: "painter", ...red, planes: blue, options: DEFAULT_OPTIONS });
    expect(kept[0]!).toBeGreaterThan(kept[2]!);
    const painted = render({ style: "painter", ...red, planes: blue, options: { ...DEFAULT_OPTIONS, paintingColours: true } });
    expect(painted[2]!).toBeGreaterThan(painted[0]!);
  });
});
