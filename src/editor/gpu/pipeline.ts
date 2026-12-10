import { outputSize } from "../geometry";
import { sanitize, type Recipe } from "../recipe";
import shader from "./adjust.wgsl?raw";

/** Samples of the tone-curve lookup table handed to the shader. */
export const CURVE_SAMPLES = 1025;
/** The Rust reference for the tone curve, so the preview and the export share one implementation. */
export interface CurveSource {
  curveLut(recipe: Recipe, n: number): Float32Array;
}

export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array;
}

const align = (n: number, to: number) => Math.ceil(n / to) * to;

/** WebGPU preview of the recipe on one source picture (the caller passes it already scaled to the preview size). */
export class GpuPreview {
  readonly lost: Promise<void>;
  private readonly srcTex: GPUTexture;
  private readonly params: GPUBuffer;
  private readonly curveBuf: GPUBuffer;
  private readonly pipeline: GPUComputePipeline;
  private out: GPUTexture | null = null;
  private bind: GPUBindGroup | null = null;
  private curveKey = "";
  private readonly ctx: GPUCanvasContext;
  private dead = false;

  private constructor(
    private readonly device: GPUDevice,
    private readonly canvas: HTMLCanvasElement,
    private readonly source: { width: number; height: number },
    private readonly curve: CurveSource,
    srcTex: GPUTexture,
    ctx: GPUCanvasContext,
  ) {
    this.srcTex = srcTex;
    this.ctx = ctx;
    this.params = device.createBuffer({ size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.curveBuf = device.createBuffer({ size: CURVE_SAMPLES * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.pipeline = device.createComputePipeline({ layout: "auto", compute: { module: device.createShaderModule({ code: shader }), entryPoint: "main" } });
    // an uncaptured error (a validation failure the browser only reports through the event) is as fatal for this
    // preview as losing the device: both resolve `lost`, and the caller falls back to the CPU
    const failed = new Promise<void>((resolve) => device.addEventListener("uncapturederror", () => resolve(), { once: true }));
    this.lost = Promise.race([device.lost.then(() => undefined), failed]).then(() => {
      this.dead = true;
    });
  }

  /** Null when there is no usable WebGPU (no API, no adapter, or the device cannot be created). */
  static async create(canvas: HTMLCanvasElement, source: ImageBitmap, curve: CurveSource): Promise<GpuPreview | null> {
    let device: GPUDevice | undefined;
    try {
      const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
      if (!gpu) return null;
      const adapter = await gpu.requestAdapter();
      if (!adapter) return null;
      device = await adapter.requestDevice();
      const max = device.limits.maxTextureDimension2D;
      if (source.width > max || source.height > max) {
        device.destroy();
        return null;
      }
      const ctx = canvas.getContext("webgpu") as GPUCanvasContext | null;
      if (!ctx) {
        device.destroy();
        return null;
      }
      ctx.configure({ device, format: "rgba8unorm", usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT, alphaMode: "opaque" });
      const srcTex = device.createTexture({
        size: [source.width, source.height],
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
      });
      device.queue.copyExternalImageToTexture({ source, flipY: false }, { texture: srcTex, premultipliedAlpha: false }, [source.width, source.height]);
      return new GpuPreview(device, canvas, source, curve, srcTex, ctx);
    } catch {
      device?.destroy(); // never leak the device when anything after requesting it throws
      return null;
    }
  }

  get isLost(): boolean {
    return this.dead;
  }

  render(input: Recipe): void {
    if (this.dead) throw new Error("gpu_lost");
    const r = sanitize(input);
    const o = outputSize(r, this.source.width, this.source.height);
    if (!this.out || this.out.width !== o.w || this.out.height !== o.h) {
      this.out?.destroy();
      this.out = this.device.createTexture({ size: [o.w, o.h], format: "rgba8unorm", usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC });
      this.canvas.width = o.w;
      this.canvas.height = o.h;
      this.bind = null;
    }
    const key = JSON.stringify(r.curve);
    const hasCurve = r.curve.length >= 2;
    if (hasCurve && key !== this.curveKey) {
      this.device.queue.writeBuffer(this.curveBuf, 0, this.curve.curveLut(r, CURVE_SAMPLES) as Float32Array<ArrayBuffer>);
      this.curveKey = key;
    }
    this.bind ??= this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.srcTex.createView() },
        { binding: 1, resource: this.out.createView() },
        { binding: 2, resource: { buffer: this.params } },
        { binding: 3, resource: { buffer: this.curveBuf } },
      ],
    });
    const u = new ArrayBuffer(80);
    const ui = new Uint32Array(u);
    const uf = new Float32Array(u);
    ui.set([this.source.width, this.source.height, o.w, o.h, o.crop.x, o.crop.y, o.crop.w, o.crop.h, r.rotate / 90, r.flipH ? 1 : 0, r.flipV ? 1 : 0, hasCurve ? 1 : 0]);
    uf.set([2 ** r.exposure, r.contrast, 2 ** (r.temperature * 0.5), r.saturation], 12);
    ui[16] = CURVE_SAMPLES;
    this.device.queue.writeBuffer(this.params, 0, u);

    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bind);
    pass.dispatchWorkgroups(Math.ceil(o.w / 8), Math.ceil(o.h / 8));
    pass.end();
    enc.copyTextureToTexture({ texture: this.out }, { texture: this.ctx.getCurrentTexture() }, [o.w, o.h]);
    this.device.queue.submit([enc.finish()]);
  }

  /** The pixels of the last render (tests and the parity check). */
  async readPixels(): Promise<Pixels> {
    if (!this.out) throw new Error("not_rendered");
    const { width, height } = this.out;
    const row = align(width * 4, 256);
    const buf = this.device.createBuffer({ size: row * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = this.device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: this.out }, { buffer: buf, bytesPerRow: row }, [width, height]);
    this.device.queue.submit([enc.finish()]);
    await buf.mapAsync(GPUMapMode.READ);
    const mapped = new Uint8Array(buf.getMappedRange());
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) data.set(mapped.subarray(y * row, y * row + width * 4), y * width * 4);
    buf.unmap();
    buf.destroy();
    return { width, height, data };
  }

  /** Simulates losing the GPU (tests): the device is destroyed, `lost` resolves. */
  loseForTest(): void {
    this.device.destroy();
  }

  dispose(): void {
    this.dead = true;
    this.out?.destroy();
    this.srcTex.destroy();
    this.params.destroy();
    this.curveBuf.destroy();
    this.device.destroy();
  }
}
