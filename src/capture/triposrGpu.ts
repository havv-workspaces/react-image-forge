// The grid step of Fast 3D on the GPU. For every point of an n x n x n grid: sample the triplane (a WGSL kernel,
// because the model's ONNX graph leaves the sampling out), then let the decoder graph turn the 120 features into a
// density and a colour. The features go from the kernel to ONNX Runtime as a GPU buffer: no round trip to the CPU.
//
// The sampling mirrors TripoSR's `query_triplane`: three planes (x,y) (x,z) (y,z), bilinear, align_corners=false,
// zeros outside, the three 40-channel results joined plane by plane into 120 features. Spike S1 checked it against
// PyTorch (triplane cosine 0.9999, 98 % of the same voxels on the sharp photos).
import { nextBatchSize, type Grid } from "./fast3d";

export const FEATURES = 120;
export const MAX_BATCH = 131072;
const MIN_BATCH = 16384;

const SAMPLE_WGSL = /* wgsl */ `
struct Params { n: u32, offset: u32, count: u32, pad: u32 };
@group(0) @binding(0) var<storage, read> tri: array<f32>;
@group(0) @binding(1) var<storage, read_write> feats: array<f32>;
@group(0) @binding(2) var<uniform> P: Params;
const H: i32 = 64; const W: i32 = 64; const C: u32 = 40u;
fn tap(base: u32, y: i32, x: i32) -> f32 {
  if (x < 0 || x >= W || y < 0 || y >= H) { return 0.0; }
  return tri[base + u32(y * W + x)];
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let local = gid.x;
  if (local >= P.count) { return; }
  let p = P.offset + local;
  let n = P.n;
  let iz = p % n; let iy = (p / n) % n; let ix = p / (n * n);
  let d = f32(n - 1u);
  let px = f32(ix) / d * 2.0 - 1.0; let py = f32(iy) / d * 2.0 - 1.0; let pz = f32(iz) / d * 2.0 - 1.0;
  for (var pl = 0u; pl < 3u; pl++) {
    var gx = px; var gy = py;
    if (pl == 1u) { gx = px; gy = pz; }
    if (pl == 2u) { gx = py; gy = pz; }
    let fx = ((gx + 1.0) * f32(W) - 1.0) * 0.5;
    let fy = ((gy + 1.0) * f32(H) - 1.0) * 0.5;
    let x0f = floor(fx); let y0f = floor(fy);
    let wx = fx - x0f; let wy = fy - y0f;
    let x0 = i32(x0f); let y0 = i32(y0f);
    for (var c = 0u; c < C; c++) {
      let base = (pl * C + c) * u32(H * W);
      let v = tap(base, y0, x0) * (1.0 - wx) * (1.0 - wy) + tap(base, y0, x0 + 1) * wx * (1.0 - wy)
            + tap(base, y0 + 1, x0) * (1.0 - wx) * wy + tap(base, y0 + 1, x0 + 1) * wx * wy;
      feats[local * 120u + pl * C + c] = v;
    }
  }
}`;

export interface DecoderSession {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array }>>;
}
export interface GridRunner {
  device: GPUDevice;
  /** `ort.Tensor.fromGpuBuffer` of the loaded runtime. */
  fromGpuBuffer(buffer: GPUBuffer, options: { dataType: "float32"; dims: readonly number[] }): unknown;
  decoder: DecoderSession;
  triplane: Float32Array;
  /** True once the GPU device was lost (a driver reset): the run stops with `gpu_lost`. */
  isLost(): boolean;
  signal?: AbortSignal;
  onProgress?(fraction: number): void;
}

export async function runGrid(g: GridRunner, n: number): Promise<Grid> {
  const { device } = g;
  const total = n * n * n;
  const density = new Float32Array(total);
  const color = new Uint8Array(total * 3);
  const decIn = g.decoder.inputNames[0]!;
  const densName = g.decoder.outputNames.find((s) => /dens/i.test(s)) ?? g.decoder.outputNames[0]!;
  const colName = g.decoder.outputNames.find((s) => /col|rgb/i.test(s)) ?? g.decoder.outputNames[1]!;

  const U = GPUBufferUsage;
  const triBuf = device.createBuffer({ size: g.triplane.byteLength, usage: U.STORAGE | U.COPY_DST });
  device.queue.writeBuffer(triBuf, 0, g.triplane as Float32Array<ArrayBuffer>);
  const featBuf = device.createBuffer({ size: MAX_BATCH * FEATURES * 4, usage: U.STORAGE | U.COPY_SRC | U.COPY_DST });
  const uniform = device.createBuffer({ size: 16, usage: U.UNIFORM | U.COPY_DST });
  try {
    const pipeline = device.createComputePipeline({ layout: "auto", compute: { module: device.createShaderModule({ code: SAMPLE_WGSL }), entryPoint: "main" } });
    const bind = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: triBuf } },
        { binding: 1, resource: { buffer: featBuf } },
        { binding: 2, resource: { buffer: uniform } },
      ],
    });
    let batch = MAX_BATCH;
    for (let off = 0; off < total; ) {
      if (g.signal?.aborted) throw new Error("aborted");
      if (g.isLost()) throw new Error("gpu_lost");
      const count = Math.min(batch, total - off);
      const t0 = performance.now();
      device.queue.writeBuffer(uniform, 0, new Uint32Array([n, off, count, 0]));
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bind);
      pass.dispatchWorkgroups(Math.ceil(count / 64));
      pass.end();
      device.queue.submit([enc.finish()]);
      const out = await g.decoder.run({ [decIn]: g.fromGpuBuffer(featBuf, { dataType: "float32", dims: [count, FEATURES] }) });
      const d = out[densName]!.data, c = out[colName]!.data;
      density.set(d.subarray(0, count), off);
      for (let i = 0; i < count * 3; i++) color[off * 3 + i] = Math.max(0, Math.min(255, Math.round(c[i]! * 255)));
      off += count;
      batch = Math.max(MIN_BATCH, nextBatchSize(batch, performance.now() - t0));
      g.onProgress?.(off / total);
    }
    return { density, color };
  } finally {
    triBuf.destroy();
    featBuf.destroy();
    uniform.destroy();
  }
}
