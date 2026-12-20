import * as THREE from "three";
import type { ExportFrame } from "./exportZip";
import { resolveLook, type Look } from "./look";
import { flipRows, unpremultiply } from "./pixels";
import { cameraPose, PRESETS, presetCameras, type Bounds, type CameraSpec, type PresetId } from "./presets";
import { resolveRenderSize } from "./size";

export interface RenderJob {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  bounds: Bounds;
  preset: PresetId;
  look: Look;
  /** Overrides the preset's cameras (the single-view export uses the camera the user is looking through). */
  cameras?: CameraSpec[];
  signal?: AbortSignal;
  /** Runs with each frame's camera just before it is drawn (a splat set sorts itself for that viewpoint here). */
  beforeRender?: (camera: THREE.Camera) => Promise<void>;
  onProgress?: (done: number, total: number) => void;
}

/** Largest texture or renderbuffer the GPU accepts: both limits apply to a multisampled render target. */
export function maxTarget(gl: THREE.WebGLRenderer): number {
  const ctx = gl.getContext();
  return Math.min(gl.capabilities.maxTextureSize, ctx.getParameter(ctx.MAX_RENDERBUFFER_SIZE) as number);
}

/**
 * Renders the preset's cameras through the SAME scene the viewer shows (so the files look like the preview),
 * into an off-screen target (2x supersampled; MSAA only when the GPU forces 1x, since both together cost ~1.5 GB of VRAM at 4000 px), one frame at a time, and returns PNG bytes. The renderer's own state
 * is restored afterwards, also when it fails or is cancelled.
 */
export async function renderFrames(job: RenderJob): Promise<ExportFrame[]> {
  const { gl, scene, bounds, preset, onProgress, signal } = job;
  const p = PRESETS[preset];
  const resolved = resolveLook(job.look, preset);
  const sizes = resolveRenderSize(p.size, { maxTexture: maxTarget(gl), supersample: 2 });
  const cameras = job.cameras ?? presetCameras(preset);

  const prevTarget = gl.getRenderTarget();
  const prevColor = gl.getClearColor(new THREE.Color());
  const prevAlpha = gl.getClearAlpha();
  const frames: ExportFrame[] = [];
  try {
    for (let i = 0; i < cameras.length; i++) {
      if (signal?.aborted) throw new DOMException("cancelled", "AbortError");
      onProgress?.(i, cameras.length);
      const cam = cameras[i]!;
      const pose = cameraPose(cam, bounds);
      const dist = Math.hypot(pose.position[0] - pose.target[0], pose.position[1] - pose.target[1], pose.position[2] - pose.target[2]);
      const camera = new THREE.PerspectiveCamera(cam.fovDeg ?? 30, sizes.render.w / sizes.render.h, dist * 0.05, dist * 10);
      camera.position.set(...pose.position);
      camera.lookAt(...pose.target);

      const rt = new THREE.WebGLRenderTarget(sizes.render.w, sizes.render.h, { samples: sizes.supersample > 1 ? 0 : 4, type: THREE.UnsignedByteType, format: THREE.RGBAFormat, colorSpace: THREE.SRGBColorSpace });
      try {
        camera.updateMatrixWorld(true);
        await job.beforeRender?.(camera);
        gl.setRenderTarget(rt);
        if (resolved.background.kind === "color") gl.setClearColor(new THREE.Color(resolved.background.hex), 1);
        else gl.setClearColor(0x000000, 0);
        gl.clear();
        gl.render(scene, camera);
        const raw = new Uint8Array(sizes.render.w * sizes.render.h * 4);
        gl.readRenderTargetPixels(rt, 0, 0, sizes.render.w, sizes.render.h, raw);
        const px = flipRows(raw, sizes.render.w, sizes.render.h);
        if (resolved.background.kind === "transparent") unpremultiply(px);
        frames.push({ preset, index: i, camera: { azimuthDeg: cam.azimuthDeg, elevationDeg: cam.elevationDeg }, bytes: await encodePng(px, sizes.render, sizes.out) });
      } finally {
        rt.dispose();
      }
      await new Promise((r) => setTimeout(r)); // let the page breathe between frames
    }
    onProgress?.(cameras.length, cameras.length);
    return frames;
  } finally {
    gl.setRenderTarget(prevTarget);
    gl.setClearColor(prevColor, prevAlpha);
  }
}

async function encodePng(px: Uint8Array, from: { w: number; h: number }, to: { w: number; h: number }): Promise<Uint8Array> {
  const src = new OffscreenCanvas(from.w, from.h);
  const sctx = src.getContext("2d");
  if (!sctx) throw new Error("export_failed");
  sctx.putImageData(new ImageData(new Uint8ClampedArray(px.buffer as ArrayBuffer, px.byteOffset, px.byteLength), from.w, from.h), 0, 0);
  let canvas = src;
  if (from.w !== to.w || from.h !== to.h) {
    canvas = new OffscreenCanvas(to.w, to.h);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("export_failed");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, to.w, to.h);
  }
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return new Uint8Array(await blob.arrayBuffer());
}
