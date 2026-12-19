// Gaussian splat set in the layout the 3DGS tools write (INRIA .ply, binary little endian): per splat a position,
// a log-scale, a rotation (w,x,y,z), a logit opacity and spherical-harmonics colour (DC + optional higher bands).
// Pure and bounds-checked: the file comes from outside, so every length is checked before any allocation.

export interface Splats {
  count: number;
  position: Float32Array; // 3 per splat
  scale: Float32Array; // 3 per splat, log of the size
  rotation: Float32Array; // 4 per splat, quaternion w x y z
  opacity: Float32Array; // 1 per splat, logit (opacity = 1 / (1 + e^-v))
  dc: Float32Array; // 3 per splat, SH band 0
  restCount: number; // f_rest_* per splat (0, 9, 24 or 45)
  rest: Float32Array; // restCount per splat
}

/** One splat is ~248 bytes with full SH; 8 million is ~2 GB, already more than a tab holds. */
export const MAX_SPLATS = 8_000_000;
const MAX_HEADER = 16 * 1024;

export class PlyError extends Error {
  constructor(readonly code: "ply_invalid" | "ply_unsupported" | "ply_too_large") {
    super(code);
  }
}

const TYPE_SIZE: Record<string, number> = {
  float: 4, float32: 4, double: 8, float64: 8, char: 1, int8: 1, uchar: 1, uint8: 1,
  short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4,
};

function readNumber(v: DataView, at: number, type: string): number {
  switch (type) {
    case "float": case "float32": return v.getFloat32(at, true);
    case "double": case "float64": return v.getFloat64(at, true);
    case "char": case "int8": return v.getInt8(at);
    case "uchar": case "uint8": return v.getUint8(at);
    case "short": case "int16": return v.getInt16(at, true);
    case "ushort": case "uint16": return v.getUint16(at, true);
    case "int": case "int32": return v.getInt32(at, true);
    default: return v.getUint32(at, true);
  }
}

export function readSplatPly(bytes: Uint8Array): Splats {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(bytes.length, MAX_HEADER)));
  const end = head.indexOf("end_header\n");
  if (!head.startsWith("ply\n") || end < 0) throw new PlyError("ply_invalid");
  const lines = head.slice(0, end).split("\n");
  let binary = false;
  let count = -1;
  let inVertex = false;
  const props: { name: string; type: string; offset: number }[] = [];
  let stride = 0;
  for (const line of lines.slice(1)) {
    const t = line.trim().split(/\s+/);
    if (t[0] === "format") {
      if (t[1] !== "binary_little_endian") throw new PlyError("ply_unsupported");
      binary = true;
    } else if (t[0] === "element") {
      inVertex = t[1] === "vertex";
      if (inVertex) {
        count = Number(t[2]);
        if (!Number.isInteger(count) || count < 0) throw new PlyError("ply_invalid");
      }
    } else if (t[0] === "property" && inVertex) {
      const size = TYPE_SIZE[t[1] ?? ""];
      if (!size || !t[2]) throw new PlyError("ply_unsupported");
      props.push({ name: t[2], type: t[1]!, offset: stride });
      stride += size;
    }
  }
  if (!binary || count < 0) throw new PlyError("ply_unsupported");
  if (count > MAX_SPLATS) throw new PlyError("ply_too_large");
  const dataStart = end + "end_header\n".length;
  if (bytes.length - dataStart < count * stride) throw new PlyError("ply_invalid");

  const by = new Map(props.map((p) => [p.name, p]));
  const need = ["x", "y", "z", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3", "f_dc_0", "f_dc_1", "f_dc_2"];
  if (need.some((n) => !by.has(n))) throw new PlyError("ply_invalid");
  let restCount = 0;
  while (by.has(`f_rest_${restCount}`)) restCount++;

  const view = new DataView(bytes.buffer, bytes.byteOffset + dataStart, count * stride);
  const col = (name: string) => by.get(name)!;
  const s: Splats = {
    count,
    position: new Float32Array(count * 3),
    scale: new Float32Array(count * 3),
    rotation: new Float32Array(count * 4),
    opacity: new Float32Array(count),
    dc: new Float32Array(count * 3),
    restCount,
    rest: new Float32Array(count * restCount),
  };
  const fill = (dst: Float32Array, per: number, names: string[]) => {
    const cols = names.map(col);
    for (let i = 0; i < count; i++) for (let k = 0; k < per; k++) dst[i * per + k] = readNumber(view, i * stride + cols[k]!.offset, cols[k]!.type);
  };
  fill(s.position, 3, ["x", "y", "z"]);
  fill(s.scale, 3, ["scale_0", "scale_1", "scale_2"]);
  fill(s.rotation, 4, ["rot_0", "rot_1", "rot_2", "rot_3"]);
  fill(s.opacity, 1, ["opacity"]);
  fill(s.dc, 3, ["f_dc_0", "f_dc_1", "f_dc_2"]);
  if (restCount) fill(s.rest, restCount, Array.from({ length: restCount }, (_, i) => `f_rest_${i}`));
  return s;
}

export function writeSplatPly(s: Splats): Uint8Array {
  const names = ["x", "y", "z", "nx", "ny", "nz", "f_dc_0", "f_dc_1", "f_dc_2"];
  for (let i = 0; i < s.restCount; i++) names.push(`f_rest_${i}`);
  names.push("opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3");
  const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${s.count}\n${names.map((n) => `property float ${n}`).join("\n")}\nend_header\n`;
  const h = new TextEncoder().encode(header);
  const stride = names.length * 4;
  const out = new Uint8Array(h.length + s.count * stride);
  out.set(h);
  const v = new DataView(out.buffer, h.length);
  const R = s.restCount;
  for (let i = 0; i < s.count; i++) {
    let o = i * stride;
    const put = (x: number) => {
      v.setFloat32(o, x, true);
      o += 4;
    };
    for (let k = 0; k < 3; k++) put(s.position[i * 3 + k]!);
    put(0), put(0), put(0);
    for (let k = 0; k < 3; k++) put(s.dc[i * 3 + k]!);
    for (let k = 0; k < R; k++) put(s.rest[i * R + k]!);
    put(s.opacity[i]!);
    for (let k = 0; k < 3; k++) put(s.scale[i * 3 + k]!);
    for (let k = 0; k < 4; k++) put(s.rotation[i * 4 + k]!);
  }
  return out;
}
