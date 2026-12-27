// The page's side of the sticker worker. It never loads ONNX Runtime: a kept picture needs no model.
import { RpcClient, type RpcResult, type RpcWorkerLike } from "../rpc/client";
import type { StickerTarget } from "./presets";

export interface RenderRequest {
  /** The picture, or the cut-out PNG when `cut`. */
  file: Blob;
  cut: boolean;
  target: StickerTarget;
  /** Outline width in pixels of a 512 frame, 0 to 24. */
  stroke: number;
  corners: "square" | "round";
  /** "png": the same sticker as PNG (the clipboard takes nothing else). */
  as?: "png";
}

export interface StickerOutput {
  blob: Blob;
  width: number;
  height: number;
  overLimit: boolean;
  /** Drawn more than twice its real size. */
  enlarged: boolean;
  /** A kept picture with see-through parts: the outline follows them and corners do nothing. */
  transparentInput: boolean;
}

let client: RpcClient | null = null;
const sticker = () => (client ??= new RpcClient(() => new Worker(new URL("./sticker.worker.ts", import.meta.url), { type: "module" }) as unknown as RpcWorkerLike));

export const renderSticker = (req: RenderRequest): Promise<RpcResult<StickerOutput>> => sticker().call<StickerOutput>("render", req);

/** A PNG with exactly these straight-alpha pixels (the browser's canvas would round see-through ones). */
export function encodePng(rgba: Uint8ClampedArray, width: number, height: number): Promise<RpcResult<Blob>> {
  const copy = rgba.slice(); // the caller's pixels stay usable
  return sticker().call<Blob>("png", { rgba: copy, width, height }, [copy.buffer]);
}

/** A picture the browser cannot read, as a PNG by the converter. */
export const decodeToPng = (file: Blob): Promise<RpcResult<Blob>> => sticker().call<Blob>("decode", { file });
