// One open picture: its pixels (the truth; the canvas only shows them), the selection strokes and undo.
import type { Patch } from "./crop";
import type { Stroke } from "./mask";

/** The rectangle of the picture one removal changed, before and after. */
export interface PatchEdit {
  x: number;
  y: number;
  w: number;
  h: number;
  before: Uint8ClampedArray;
  after: Uint8ClampedArray;
}

interface Step {
  strokesBefore: readonly Stroke[];
  strokesAfter: readonly Stroke[];
  /** Set for a removal: the changed pixels, and which version of the picture each side is. */
  edits?: PatchEdit[];
  from: number;
  to: number;
}

const MAX_STEPS = 20;
const MAX_HISTORY_BYTES = 256 * 1024 * 1024;

const bytesOf = (step: Step) => step.edits?.reduce((n, e) => n + e.before.length + e.after.length, 0) ?? 0;

export class EditSession {
  private past: Step[] = [];
  private future: Step[] = [];
  private selection: readonly Stroke[] = [];
  /** 0 is the opened picture; every removal makes a new number. */
  private version = 0;
  private last = 0;
  private saved = 0;

  constructor(
    readonly rgba: Uint8ClampedArray,
    readonly width: number,
    readonly height: number,
    private readonly maxBytes = MAX_HISTORY_BYTES,
  ) {}

  get strokes(): readonly Stroke[] {
    return this.selection;
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
  /** There is a removal that was not downloaded. */
  get dirty(): boolean {
    return this.version !== 0 && this.version !== this.saved;
  }

  addStroke(stroke: Stroke): void {
    this.push([...this.selection, stroke]);
  }
  clearSelection(): void {
    if (this.selection.length) this.push([]);
  }
  /** A finished removal; the selection it used goes away with it. */
  apply(edits: PatchEdit[]): void {
    if (!edits.length) return;
    this.push([], edits);
  }

  undo(): void {
    const step = this.past.pop();
    if (!step) return;
    this.future.push(step);
    for (let i = (step.edits?.length ?? 0) - 1; i >= 0; i--) this.write(step.edits![i]!, step.edits![i]!.before);
    this.selection = step.strokesBefore;
    this.version = step.from;
  }
  redo(): void {
    const step = this.future.pop();
    if (!step) return;
    this.past.push(step);
    for (const e of step.edits ?? []) this.write(e, e.after);
    this.selection = step.strokesAfter;
    this.version = step.to;
  }
  /** Which picture is shown now. */
  get revision(): number {
    return this.version;
  }
  /** `revision`: the picture that was written (it may have changed while the file was being made). */
  markSaved(revision = this.version): void {
    this.saved = revision;
  }

  private push(strokes: readonly Stroke[], edits?: PatchEdit[]): void {
    const from = this.version;
    const to = edits ? ++this.last : from;
    for (const e of edits ?? []) this.write(e, e.after);
    this.past.push({ strokesBefore: this.selection, strokesAfter: strokes, edits, from, to });
    this.future = [];
    this.selection = strokes;
    this.version = to;
    if (this.past.length > MAX_STEPS) this.past.shift();
    // older steps go first when the pictures kept for undo grow too large; the newest always stays
    let total = this.past.reduce((n, s) => n + bytesOf(s), 0);
    while (total > this.maxBytes && this.past.length > 1) total -= bytesOf(this.past.shift()!);
  }

  private write(e: PatchEdit, pixels: Uint8ClampedArray): void {
    for (let row = 0; row < e.h; row++) this.rgba.set(pixels.subarray(row * e.w * 4, (row + 1) * e.w * 4), ((e.y + row) * this.width + e.x) * 4);
  }
}

/** What `painted` (a crop at `patch`) changes in the picture, as the smallest rectangle; null when nothing does. */
export function editFrom(rgba: Uint8ClampedArray, width: number, height: number, patch: Patch, painted: Uint8ClampedArray): PatchEdit | null {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = Math.max(0, patch.y); y < Math.min(height, patch.y + patch.side); y++) {
    for (let x = Math.max(0, patch.x); x < Math.min(width, patch.x + patch.side); x++) {
      const from = ((y - patch.y) * patch.side + (x - patch.x)) * 4;
      const to = (y * width + x) * 4;
      if (painted[from] === rgba[to] && painted[from + 1] === rgba[to + 1] && painted[from + 2] === rgba[to + 2] && painted[from + 3] === rgba[to + 3]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const before = new Uint8ClampedArray(w * h * 4);
  const after = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    const to = ((y0 + row) * width + x0) * 4;
    const from = ((y0 + row - patch.y) * patch.side + (x0 - patch.x)) * 4;
    before.set(rgba.subarray(to, to + w * 4), row * w * 4);
    after.set(painted.subarray(from, from + w * 4), row * w * 4);
  }
  return { x: x0, y: y0, w, h, before, after };
}
