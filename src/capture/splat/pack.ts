// A small binary container for the checkpoints of the high-quality build: the camera solve is a tree of numbers, arrays
// and typed arrays (and a few Maps/Sets), too big and too slow as JSON text. Layout: "OCP1", payload length (u32), header
// length (u32), the header (JSON, a tagged tree), padding to 8, then the typed arrays' bytes. Nothing here executes or
// allocates what the bytes ask for before checking it fits: a damaged checkpoint is `pack_corrupt`, never a crash.

const MAGIC = [0x4f, 0x43, 0x50, 0x31]; // "OCP1"
const PREFIX = 12;
const MAX_DEPTH = 64;

const TYPED = { Int8Array, Uint8Array, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array } as const;
type TypedName = keyof typeof TYPED;
const isTypedName = (n: string): n is TypedName => Object.prototype.hasOwnProperty.call(TYPED, n);

const fail = (code: "pack_unsupported" | "pack_corrupt"): never => {
  throw new Error(code);
};

export function packValue(value: unknown): Uint8Array {
  const parts: Uint8Array[] = [];
  let payload = 0;
  const seen = new WeakSet<object>();

  const encode = (v: unknown, depth: number): unknown => {
    if (depth > MAX_DEPTH) return fail("pack_unsupported");
    if (v === null || typeof v === "string" || typeof v === "boolean") return v;
    if (typeof v === "number") return Number.isFinite(v) ? v : { $n: String(v) };
    if (typeof v !== "object") return fail("pack_unsupported"); // undefined at the top, functions, symbols, bigint
    if (seen.has(v)) return fail("pack_unsupported"); // a cycle or a shared object: neither is kept
    seen.add(v);
    try {
      if (ArrayBuffer.isView(v)) {
        const name = v.constructor.name;
        if (!isTypedName(name) || v.constructor !== TYPED[name]) return fail("pack_unsupported");
        const ta = v as Uint8Array;
        const size = TYPED[name].BYTES_PER_ELEMENT;
        const pad = (size - (payload % size)) % size;
        if (pad) {
          parts.push(new Uint8Array(pad));
          payload += pad;
        }
        const node = { $t: name, o: payload, n: ta.length };
        parts.push(new Uint8Array(ta.buffer, ta.byteOffset, ta.byteLength));
        payload += ta.byteLength;
        return node;
      }
      if (Array.isArray(v)) return v.map((x) => encode(x, depth + 1));
      if (v instanceof Map) return { $m: [...v].map(([k, x]) => [encode(k, depth + 1), encode(x, depth + 1)]) };
      if (v instanceof Set) return { $s: [...v].map((x) => encode(x, depth + 1)) };
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) return fail("pack_unsupported");
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = encode(x, depth + 1);
      return { $o: out };
    } finally {
      seen.delete(v); // only a cycle is refused, not the same array used twice
    }
  };

  const header = new TextEncoder().encode(JSON.stringify(encode(value, 0)));
  const headerEnd = PREFIX + header.length;
  const start = Math.ceil(headerEnd / 8) * 8;
  const out = new Uint8Array(start + payload);
  out.set(MAGIC, 0);
  const dv = new DataView(out.buffer);
  dv.setUint32(4, payload, true);
  dv.setUint32(8, header.length, true);
  out.set(header, PREFIX);
  let at = start;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function unpackValue(bytes: Uint8Array): unknown {
  if (bytes.length < PREFIX || MAGIC.some((m, i) => bytes[i] !== m)) return fail("pack_corrupt");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const payload = dv.getUint32(4, true);
  const headerLength = dv.getUint32(8, true);
  const start = Math.ceil((PREFIX + headerLength) / 8) * 8;
  if (headerLength > bytes.length - PREFIX || start + payload !== bytes.length) return fail("pack_corrupt");
  let tree: unknown;
  try {
    tree = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(PREFIX, PREFIX + headerLength)));
  } catch {
    return fail("pack_corrupt");
  }

  const decode = (n: unknown, depth: number): unknown => {
    if (depth > MAX_DEPTH) return fail("pack_corrupt");
    if (n === null || typeof n === "string" || typeof n === "boolean" || typeof n === "number") return n;
    if (Array.isArray(n)) return n.map((x) => decode(x, depth + 1));
    if (typeof n !== "object") return fail("pack_corrupt");
    const o = n as Record<string, unknown>;
    if (typeof o.$n === "string") {
      const v = { NaN, Infinity, "-Infinity": -Infinity }[o.$n];
      return v === undefined ? fail("pack_corrupt") : v;
    }
    if (typeof o.$t === "string") {
      const name = o.$t;
      if (!isTypedName(name) || !Number.isInteger(o.o) || !Number.isInteger(o.n)) return fail("pack_corrupt");
      const ctor = TYPED[name];
      const off = o.o as number, len = o.n as number;
      if (off < 0 || len < 0 || off + len * ctor.BYTES_PER_ELEMENT > payload) return fail("pack_corrupt");
      // copied out: the checkpoint's own buffer is not aligned for every element size
      return new ctor(bytes.slice(start + off, start + off + len * ctor.BYTES_PER_ELEMENT).buffer);
    }
    if (Array.isArray(o.$m)) {
      const m = new Map<unknown, unknown>();
      for (const e of o.$m as unknown[]) {
        if (!Array.isArray(e) || e.length !== 2) return fail("pack_corrupt");
        m.set(decode(e[0], depth + 1), decode(e[1], depth + 1));
      }
      return m;
    }
    if (Array.isArray(o.$s)) return new Set((o.$s as unknown[]).map((x) => decode(x, depth + 1)));
    if (o.$o && typeof o.$o === "object" && !Array.isArray(o.$o)) {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(o.$o as Record<string, unknown>)) {
        if (k === "__proto__") return fail("pack_corrupt");
        out[k] = decode(x, depth + 1);
      }
      return out;
    }
    return fail("pack_corrupt");
  };
  return decode(tree, 0);
}
