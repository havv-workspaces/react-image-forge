import type { AppTheme } from "../themes";

const MAX_WIDTH = 1280;

/** The canvas is the window in CSS pixels (no device-pixel scaling), at most 1280 wide: CSS stretches it, and it sits under a veil. */
export function canvasSize(viewWidth: number, viewHeight: number): { w: number; h: number } {
  const vw = Number.isFinite(viewWidth) && viewWidth > 0 ? viewWidth : 1;
  const vh = Number.isFinite(viewHeight) && viewHeight > 0 ? viewHeight : 1;
  const k = Math.min(1, MAX_WIDTH / vw);
  return { w: Math.max(1, Math.round(vw * k)), h: Math.max(1, Math.round(vh * k)) };
}

/** Heavy work is running (a conversion queued or running, an AI job live): the motion slows down to leave the CPU to it. */
export const rowsBusy = (rows: readonly { status: string }[]): boolean => rows.some((r) => r.status === "queued" || r.status === "working");
export const jobsBusy = (jobs: readonly { status: string }[]): boolean => jobs.some((j) => j.status === "queued" || j.status === "download" || j.status === "run");
export const isBusy = (rows: readonly { status: string }[], jobs: readonly { status: string }[]): boolean => rowsBusy(rows) || jobsBusy(jobs);

export type { AppTheme };
