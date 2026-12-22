// Reads a video in the page and keeps the frames worth reconstructing from (see frames.ts for the rules). The video
// never leaves the device: it is played into a <video> element from a blob URL (the site's CSP allows `media-src blob:`
// for exactly this), seeked to a few moments per window, and the sharpest picture of each window is kept as a JPEG.
import { differenceHash } from "../duplicates";
import { fitWithin } from "../photoMeta";
import { sharpnessRatio } from "../qc";
import { candidateTimes, chooseFrames, frameWarnings, planWindows, targetFrameCount, VIDEO_LIMITS, type Candidate, type FrameWarning } from "./frames";

export interface ExtractedFrame {
  /** Position among the kept frames, from 0. */
  index: number;
  time: number;
  width: number;
  height: number;
  sharpness: number;
  jpeg: Blob;
}
export interface ExtractResult {
  frames: ExtractedFrame[];
  durationSec: number;
  /** Windows the video was cut into (the frames wanted). */
  windows: number;
  droppedBlur: number;
  droppedDuplicate: number;
  warnings: FrameWarning[];
}
export interface ExtractOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

const QC_SIDE = 512;
const JPEG_QUALITY = 0.92;
const WAIT_MS = 20_000;

function once(target: EventTarget, ok: string, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (e: () => void) => {
      clearTimeout(timer);
      target.removeEventListener(ok, onOk);
      target.removeEventListener("error", onErr);
      signal?.removeEventListener("abort", onAbort);
      e();
    };
    const onOk = () => done(resolve);
    const onErr = () => done(() => reject(new Error("video_unsupported")));
    const onAbort = () => done(() => reject(new Error("aborted")));
    const timer = setTimeout(() => done(() => reject(new Error("video_unsupported"))), WAIT_MS);
    target.addEventListener(ok, onOk, { once: true });
    target.addEventListener("error", onErr, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function canvasOf(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("video_unsupported");
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}
const toJpeg = (c: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("video_unsupported"))), "image/jpeg", JPEG_QUALITY));

/**
 * Throws a fixed code: `video_unsupported` (the browser cannot decode it), `video_too_large`, `video_too_short`,
 * `video_too_long`, `video_unreadable` (no usable duration) or `aborted`.
 */
export async function extractFrames(file: File, opts: ExtractOptions = {}): Promise<ExtractResult> {
  if (file.size > VIDEO_LIMITS.maxBytes) throw new Error("video_too_large");
  if (file.type && !file.type.startsWith("video/")) throw new Error("video_unsupported");
  const { signal } = opts;
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    video.src = url;
    await once(video, "loadedmetadata", signal);
    const durationSec = video.duration;
    const wanted = targetFrameCount(durationSec);
    if (!video.videoWidth || !video.videoHeight) throw new Error("video_unsupported");

    const small = fitWithin(video.videoWidth, video.videoHeight, QC_SIDE);
    const full = fitWithin(video.videoWidth, video.videoHeight, VIDEO_LIMITS.frameLongSide);
    const probe = canvasOf(small.width, small.height);
    const keep = canvasOf(full.width, full.height);
    const windows = planWindows(durationSec, wanted);
    const candidates: Candidate[] = [];
    const jpegs = new Map<number, { jpeg: Blob; width: number; height: number }>();

    for (let w = 0; w < windows.length; w++) {
      if (signal?.aborted) throw new Error("aborted");
      let best: Candidate | null = null;
      for (const time of candidateTimes(windows[w]!, VIDEO_LIMITS.candidatesPerWindow)) {
        video.currentTime = time;
        await once(video, "seeked", signal);
        probe.ctx.drawImage(video, 0, 0, small.width, small.height);
        const thumb = { rgba: probe.ctx.getImageData(0, 0, small.width, small.height).data, width: small.width, height: small.height };
        const c: Candidate = { window: w, time, sharpness: sharpnessRatio(thumb), hash: differenceHash(thumb) };
        candidates.push(c);
        if (!best || c.sharpness > best.sharpness) {
          best = c;
          keep.ctx.drawImage(video, 0, 0, full.width, full.height); // the frame is still the current one
        }
      }
      if (best) jpegs.set(w, { jpeg: await toJpeg(keep.canvas), width: full.width, height: full.height });
      opts.onProgress?.(w + 1, windows.length);
    }

    const chosen = chooseFrames(candidates);
    const frames: ExtractedFrame[] = chosen.kept.map((c, index) => {
      const j = jpegs.get(c.window)!;
      return { index, time: c.time, width: j.width, height: j.height, sharpness: c.sharpness, jpeg: j.jpeg };
    });
    return { frames, durationSec, windows: windows.length, droppedBlur: chosen.droppedBlur, droppedDuplicate: chosen.droppedDuplicate, warnings: frameWarnings({ durationSec, kept: frames.length }) };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
