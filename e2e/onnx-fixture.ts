// Tiny ONNX models built byte by byte (no model file is committed, nothing is downloaded): enough to drive the
// real worker, the real ONNX Runtime and the real Rust/wasm post-processing in the e2e tests.
import { createHash } from "node:crypto";

const varint = (n: number): number[] => {
  const out: number[] = [];
  let v = n;
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
};
const tag = (field: number, wire: number) => varint((field << 3) | wire);
const str = (field: number, s: string) => [...tag(field, 2), ...varint(Buffer.byteLength(s)), ...Buffer.from(s)];
const msg = (field: number, body: number[]) => [...tag(field, 2), ...varint(body.length), ...body];
const int = (field: number, n: number) => [...tag(field, 0), ...varint(n)];

function valueInfo(name: string, dims: (number | string)[]): number[] {
  const shape = dims.flatMap((d) => msg(1, typeof d === "number" ? int(1, d) : str(2, d)));
  const tensorType = [...int(1, 1) /* float */, ...msg(2, shape)];
  return [...str(1, name), ...msg(2, msg(1, tensorType))];
}
const attrInts = (name: string, ints: number[]) => msg(5, [...str(1, name), ...int(20, 7), ...ints.flatMap((i) => int(8, i))]);
const attrInt = (name: string, v: number) => msg(5, [...str(1, name), ...int(20, 2), ...int(3, v)]);
const attrStr = (name: string, v: string) => msg(5, [...str(1, name), ...int(20, 3), ...str(4, v)]);

function model(graph: number[]): Uint8Array {
  return Uint8Array.from([...int(1, 8) /* ir_version */, ...msg(8, [...str(1, ""), ...int(2, 13)]) /* opset 13 */, ...msg(7, graph)]);
}

/** `input_image [1,3,S,S]` -> mean over channels -> `output_image [1,1,S,S]`: a mask that is bright where the picture is. */
export function backgroundFixture(size = 1024): Uint8Array {
  const node = msg(1, [...str(1, "input_image"), ...str(2, "output_image"), ...str(3, "mean"), ...str(4, "ReduceMean"), ...attrInts("axes", [1]), ...attrInt("keepdims", 1)]);
  return model([...node, ...str(2, "bg"), ...msg(11, valueInfo("input_image", [1, 3, size, size])), ...msg(12, valueInfo("output_image", [1, 1, size, size]))]);
}

/** `input [1,3,H,W]` -> nearest-neighbour x4 -> `output [1,3,4H,4W]`: what a perfect upscaler would return. */
export function upscaleFixture(): Uint8Array {
  const scales = [...Buffer.from(new Float32Array([1, 1, 4, 4]).buffer)];
  const initializer = msg(5, [...int(1, 4), ...int(2, 1), ...str(8, "scales"), ...msg(9, scales)]);
  const node = msg(1, [...str(1, "input"), ...str(1, ""), ...str(1, "scales"), ...str(2, "output"), ...str(3, "up"), ...str(4, "Resize"), ...attrStr("mode", "nearest")]);
  return model([...node, ...str(2, "up"), ...initializer, ...msg(11, valueInfo("input", [1, 3, "h", "w"])), ...msg(12, valueInfo("output", [1, 3, "oh", "ow"]))]);
}

/** `image [1,3,512,512]` and `mask [1,1,512,512]` -> `output [1,3,512,512]`: pure red (0..255) everywhere, whatever comes in. */
export function inpaintFixture(): Uint8Array {
  const tensor = (name: string, dims: number[], values: number[]) =>
    msg(5, [...dims.flatMap((d) => int(1, d)), ...int(2, 1), ...str(8, name), ...msg(9, [...Buffer.from(new Float32Array(values).buffer)])]);
  const op = (type: string, inputs: string[], output: string) => msg(1, [...inputs.flatMap((i) => str(1, i)), ...str(2, output), ...str(3, output), ...str(4, type)]);
  return model([
    ...op("Mul", ["image", "mask"], "masked"),
    ...op("Mul", ["masked", "zero"], "nothing"),
    ...op("Add", ["nothing", "red"], "output"),
    ...str(2, "inpaint"),
    ...tensor("zero", [1], [0]),
    ...tensor("red", [1, 3, 1, 1], [255, 0, 0]),
    ...msg(11, valueInfo("image", [1, 3, 512, 512])),
    ...msg(11, valueInfo("mask", [1, 1, 512, 512])),
    ...msg(12, valueInfo("output", [1, 3, 512, 512])),
  ]);
}

export const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/** The files the app fetches for one model: a manifest and a single part, content-addressed like the real ones. */
export function modelFiles(id: string, bytes: Uint8Array): { manifest: string; partPath: string; part: Uint8Array } {
  const sum = sha256(bytes);
  const file = `p/${id}.${sum.slice(0, 8)}.part0`;
  const manifest = JSON.stringify({ id, feature: "test", sha256: sum, bytes: bytes.length, license: "MIT", parts: [{ file, sha256: sum, bytes: bytes.length }] });
  return { manifest, partPath: `/models/${id}/${file}`, part: bytes };
}

const constant = (name: string, dims: number[], values: number[]) =>
  msg(5, [...dims.flatMap((d) => int(1, d)), ...int(2, 1), ...str(8, name), ...msg(9, [...Buffer.from(new Float32Array(values).buffer)])]);
const node = (type: string, inputs: string[], output: string, attrs: number[] = []) =>
  msg(1, [...inputs.flatMap((i) => str(1, i)), ...str(2, output), ...str(3, output), ...str(4, type), ...attrs]);

/** `image [1,3,h,w]` -> `lines [1,1,h,w]`: the mean of the channels, so dark places count as ink. */
export function linesFixture(): Uint8Array {
  return model([...node("ReduceMean", ["image"], "lines", [...attrInts("axes", [1]), ...attrInt("keepdims", 1)]), ...str(2, "lines"), ...msg(11, valueInfo("image", [1, 3, "h", "w"])), ...msg(12, valueInfo("lines", [1, 1, "h", "w"]))]);
}

/** `input_image [1,3,512,512]` in -1..1 -> `output_image`: the same with its sign turned. */
export function portraitFixture(): Uint8Array {
  return model([...node("Neg", ["input_image"], "output_image"), ...str(2, "portrait"), ...msg(11, valueInfo("input_image", [1, 3, 512, 512])), ...msg(12, valueInfo("output_image", [1, 3, 512, 512]))]);
}

/** `content [1,h,w,3]` and one input per style vector -> the inverted picture. */
export function painterFixture(sizes: readonly number[]): Uint8Array {
  return model([
    ...node("Sub", ["one", "content"], "output"),
    ...str(2, "painter"),
    ...constant("one", [1], [1]),
    ...msg(11, valueInfo("content", [1, "h", "w", 3])),
    ...sizes.flatMap((n, i) => msg(11, valueInfo(`style_${i}`, [1, n, 1, 1]))),
    ...msg(12, valueInfo("output", [1, "h", "w", 3])),
  ]);
}

/** `input [1,3,512,512]` grey -> `output [1,2,512,512]`: a and b both 40 times the grey, a warm tint. */
export function colourFixture(): Uint8Array {
  return model([
    ...node("ReduceMean", ["input"], "grey", [...attrInts("axes", [1]), ...attrInt("keepdims", 1)]),
    ...node("Mul", ["grey", "forty"], "tone"),
    ...node("Concat", ["tone", "tone"], "output", attrInt("axis", 1)),
    ...str(2, "colour"),
    ...constant("forty", [1], [40]),
    ...msg(11, valueInfo("input", [1, 3, 512, 512])),
    ...msg(12, valueInfo("output", [1, 2, 512, 512])),
  ]);
}
