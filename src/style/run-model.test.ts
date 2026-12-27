import { describe, expect, it, vi } from "vitest";
import { PAINTER_INPUTS } from "./painter-inputs";
import { runStyle, type StyleDeps, type StyleRequest } from "./run-model";

function setup() {
  const seen: { id: string; feeds: Record<string, { data: Float32Array; dims: number[] }>; cpu: boolean }[] = [];
  const resizes: [number, number][] = [];
  const answer = (id: string, feeds: Record<string, { data: Float32Array; dims: number[] }>) => {
    const [, , h = 0, w = 0] = feeds.image?.dims ?? [];
    if (id.startsWith("line")) return new Float32Array(w * h).fill(0.5);
    if (id === "portrait") return new Float32Array(3 * 512 * 512);
    if (id === "ddcolor-tiny") return new Float32Array(2 * 512 * 512);
    const [, ph, pw] = feeds.content!.dims;
    return new Float32Array(ph! * pw! * 3);
  };
  const deps: StyleDeps = {
    resize: (_rgba, _w, _h, tw, th) => {
      resizes.push([tw, th]);
      return new Uint8ClampedArray(tw * th * 4).fill(255);
    },
    run: async (id, feeds) => (seen.push({ id, feeds, cpu: false }), answer(id, feeds)),
    runCpu: async (id, feeds) => (seen.push({ id, feeds, cpu: true }), answer(id, feeds)),
  };
  return { deps, seen, resizes };
}
const request = (model: StyleRequest["model"], width = 100, height = 60): StyleRequest => {
  const base = { rgba: new Uint8ClampedArray(width * height * 4).fill(255), width, height };
  return model === "painter" ? { ...base, model, vectors: new Float32Array(PAINTER_INPUTS.reduce((a, b) => a + b)) } : { ...base, model };
};

describe("runStyle", () => {
  it("gives a line model RGB 0..1 in NCHW, at most 1024 long, sides in sixteens, and returns one plane", async () => {
    const t = setup();
    const out = await runStyle(t.deps, request("linePen", 3000, 1000));
    expect(t.resizes).toEqual([[1024, 336]]);
    expect(t.seen[0]!.id).toBe("line-pen");
    expect(t.seen[0]!.feeds.image!.dims).toEqual([1, 3, 336, 1024]);
    expect(t.seen[0]!.feeds.image!.data[0]).toBe(1);
    expect([out.width, out.height, out.data.length]).toEqual([1024, 336, 1024 * 336]);
  });
  it("does not enlarge a small picture beyond the next sixteen", async () => {
    const t = setup();
    await runStyle(t.deps, request("lineContour", 100, 60));
    expect(t.resizes).toEqual([[96, 64]]);
  });
  it("gives the portrait model -1..1 at 512 x 512", async () => {
    const t = setup();
    const out = await runStyle(t.deps, request("portrait", 400, 400));
    expect(t.seen[0]!.feeds.input_image!.dims).toEqual([1, 3, 512, 512]);
    expect(t.seen[0]!.feeds.input_image!.data[0]).toBe(1);
    expect([out.width, out.height, out.data.length]).toEqual([512, 512, 3 * 512 * 512]);
  });
  it("gives the painter the picture in NHWC and every style vector by name", async () => {
    const t = setup();
    const out = await runStyle(t.deps, request("painter", 640, 480));
    const feeds = t.seen[0]!.feeds;
    expect(Object.keys(feeds)).toHaveLength(1 + PAINTER_INPUTS.length);
    expect(feeds.content!.dims).toEqual([1, 480, 640, 3]);
    expect(feeds.style_0!.dims).toEqual([1, PAINTER_INPUTS[0], 1, 1]);
    expect([out.width, out.height]).toEqual([640, 480]);
  });
  it("runs colourising on the CPU only, from a grey copy", async () => {
    const t = setup();
    const out = await runStyle(t.deps, request("colour", 40, 40));
    expect(t.seen.map((s) => s.cpu)).toEqual([true]);
    expect(t.seen[0]!.feeds.input!.dims).toEqual([1, 3, 512, 512]);
    expect([out.width, out.height, out.data.length]).toEqual([512, 512, 2 * 512 * 512]);
  });
  it("hands the model no see-through pixels: clear ones take their neighbours' colour, a portrait gets white", async () => {
    for (const [model, expected] of [["linePen", 0], ["portrait", 1]] as const) {
      const t = setup();
      const spy = vi.fn(t.deps.resize);
      t.deps.resize = spy;
      const rgba = new Uint8ClampedArray(2 * 1 * 4);
      rgba.set([0, 0, 0, 255]);
      await runStyle(t.deps, { model, rgba, width: 2, height: 1 });
      const given = spy.mock.calls[0]![0];
      expect(given[7]).toBe(255);
      expect(given[4]).toBe(expected * 255);
    }
  });
  it("refuses bad requests with ai_failed", async () => {
    const t = setup();
    const bad: unknown[] = [
      { ...request("linePen"), model: "nope" },
      { ...request("linePen"), width: 0 },
      { ...request("linePen"), rgba: new Uint8ClampedArray(8) },
      { ...request("painter"), vectors: new Float32Array(10) },
    ];
    for (const req of bad) await expect(runStyle(t.deps, req as StyleRequest)).rejects.toThrow("ai_failed");
  });
  it("refuses an output of the wrong size", async () => {
    const t = setup();
    t.deps.run = async () => new Float32Array(3);
    await expect(runStyle(t.deps, request("linePen"))).rejects.toThrow("ai_failed");
  });
});
