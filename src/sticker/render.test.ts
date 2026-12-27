import { describe, expect, it } from "vitest";
import { PRESETS } from "./presets";
import { dropSpecks, layOver, outline, place, roundCorners, subjectBox, visibleBox } from "./render";

const plane = (w: number, h: number, rect?: { x: number; y: number; w: number; h: number; v?: number }) => {
  const a = new Uint8Array(w * h);
  if (rect) for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) a[y * w + x] = rect.v ?? 255;
  return a;
};

describe("dropSpecks", () => {
  it("removes islands under 0.5 % of the largest one and keeps the rest", () => {
    const a = plane(60, 40, { x: 0, y: 0, w: 20, h: 20 });
    for (let x = 30; x < 40; x++) a[5 * 60 + x] = 255; // 10 pixels
    a[30 * 60 + 50] = 255; // 1 pixel, under the threshold of 2
    const out = dropSpecks(a, 60, 40);
    expect(out[0]).toBe(255);
    expect(out[5 * 60 + 35]).toBe(255);
    expect(out[30 * 60 + 50]).toBe(0);
  });
});

describe("subjectBox", () => {
  it("is null without a solid pixel", () => {
    expect(subjectBox(new Uint8Array(100).fill(127), 10, 10)).toBeNull();
  });
  it("covers the soft edge too", () => {
    const a = plane(10, 10, { x: 3, y: 4, w: 2, h: 2 });
    a[4 * 10 + 5] = 16;
    expect(subjectBox(a, 10, 10)).toEqual({ x: 3, y: 4, w: 3, h: 2 });
  });
});

describe("outline", () => {
  it("of 8 covers exactly 8 pixels outside the shape", () => {
    const w = 41;
    const a = new Uint8Array(w * w);
    a[20 * w + 20] = 255;
    const o = outline(a, w, w, 8);
    expect(o[20 * w + 28]).toBe(255);
    expect(o[20 * w + 29]).toBe(0);
    expect(outline(a, w, w, 0).every((v) => v === 0)).toBe(true);
  });
});

describe("place", () => {
  it("centres a wide picture in a square frame with room for the outline", () => {
    expect(place({ w: 1000, h: 500 }, PRESETS.whatsapp, 8)).toMatchObject({ canvasW: 512, canvasH: 512, x: 16, w: 480, h: 240, y: 136, strokePx: 8 });
  });
  it("sizes a tight frame so the longer canvas side is exactly 1080", () => {
    const t = place({ w: 300, h: 600 }, PRESETS.instagram, 8);
    expect(Math.max(t.canvasW, t.canvasH)).toBe(1080);
    expect(t.x).toBeGreaterThanOrEqual(t.strokePx);
    expect(t.y).toBeGreaterThanOrEqual(t.strokePx);
    expect(t.x + t.w + t.strokePx).toBeLessThanOrEqual(t.canvasW);
  });
  it("never draws a side of zero", () => {
    expect(place({ w: 5000, h: 3 }, PRESETS.telegram, 24).h).toBeGreaterThanOrEqual(1);
  });
});

describe("roundCorners", () => {
  it("cuts the corners and keeps the centre", () => {
    const a = roundCorners(100, 50);
    expect(a[0]).toBe(0);
    expect(a[25 * 100 + 50]).toBe(255);
    expect(a[50]).toBe(255); // middle of the top edge
  });
});

describe("layOver", () => {
  it("puts white under the picture where the outline is", () => {
    const rgba = new Uint8ClampedArray([10, 20, 30, 255, 0, 0, 0, 0, 0, 0, 0, 0, 100, 100, 100, 128]);
    layOver(rgba, new Uint8Array([255, 255, 0, 255]));
    expect([...rgba.subarray(0, 4)]).toEqual([10, 20, 30, 255]); // opaque picture wins
    expect([...rgba.subarray(4, 8)]).toEqual([255, 255, 255, 255]); // outline alone
    expect(rgba[11]).toBe(0); // neither
    expect(rgba[15]).toBe(255); // a soft pixel over white is opaque and lighter
    expect(rgba[12]).toBe(177);
  });
});

describe("visibleBox", () => {
  it("keeps a faint picture that has no solid pixel", () => {
    expect(visibleBox(plane(10, 10, { x: 2, y: 3, w: 4, h: 2, v: 100 }), 10, 10)).toEqual({ x: 2, y: 3, w: 4, h: 2 });
  });
  it("is null when nothing shows", () => {
    expect(visibleBox(new Uint8Array(100), 10, 10)).toBeNull();
  });
});

describe("outline and see-through areas", () => {
  // a solid 60x60 square with a see-through window in its middle
  const w = 100;
  const picture = plane(w, w, { x: 20, y: 20, w: 60, h: 60 });
  for (let y = 44; y < 56; y++) for (let x = 44; x < 56; x++) picture[y * w + x] = 60;

  it("puts no white behind a see-through area deep inside the picture", () => {
    expect(outline(picture, w, w, 8)[50 * w + 50]).toBe(0);
  });
  it("still backs a soft edge as wide as the outline", () => {
    const soft = plane(w, w, { x: 20, y: 20, w: 60, h: 60 });
    for (let y = 20; y < 80; y++) for (let x = 80; x < 87; x++) soft[y * w + x] = 60;
    const o = outline(soft, w, w, 8);
    expect(o[50 * w + 80]).toBe(255);
    expect(o[50 * w + 86]).toBeGreaterThan(0);
  });
  it("still surrounds a hole", () => {
    const holed = picture.slice();
    for (let y = 44; y < 56; y++) for (let x = 44; x < 56; x++) holed[y * w + x] = 0;
    expect(outline(holed, w, w, 8)[50 * w + 45]).toBe(255);
  });
});
