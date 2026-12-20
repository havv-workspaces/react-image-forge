import { zipFiles } from "../../lib/zip";
import type { CameraSpec, PresetId } from "./presets";

export interface ExportFrame {
  preset: PresetId;
  /** Zero-based position in the preset. */
  index: number;
  camera: Pick<CameraSpec, "azimuthDeg" | "elevationDeg">;
  bytes: Uint8Array;
}

const pad = (n: number, width: number) => String(Math.round(n)).padStart(width, "0");

/** `ecommerce-8-02-az045-el15.png`: sorts in camera order and carries no user text. */
export function exportFileName(preset: PresetId, index: number, camera: Pick<CameraSpec, "azimuthDeg" | "elevationDeg">): string {
  return `${preset}-${pad(index + 1, 2)}-az${pad(camera.azimuthDeg, 3)}-el${pad(camera.elevationDeg, 2)}.png`;
}

/** Stores the PNG frames in the given order (PNG is already compressed). */
export async function zipExport(frames: ExportFrame[]): Promise<Blob> {
  if (frames.length === 0) throw new Error("nothing_to_export");
  return zipFiles(frames.map((f) => ({ name: exportFileName(f.preset, f.index, f.camera), bytes: f.bytes })));
}
