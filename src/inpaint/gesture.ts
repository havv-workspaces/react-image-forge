// Pointer events to strokes: one finger (or the mouse) draws, two fingers pan and zoom. A second finger that lands
// while a stroke is open drops the stroke, and nothing draws again until every finger is up.
import type { Stroke } from "./mask";

export interface Pinch {
  /** Movement of the midpoint and change of the distance, since the last report; (x, y) is the midpoint. */
  dx: number;
  dy: number;
  factor: number;
  x: number;
  y: number;
}

type Point = [number, number];

export class Gesture {
  private readonly down_ = new Map<number, Point>();
  private stroke: { id: number; stroke: Stroke & { points: Point[] } } | null = null;
  private pinched = false;

  constructor(
    private readonly tool: () => Pick<Stroke, "tool" | "size">,
    /** Screen to picture coordinates. */
    private readonly toImage: (x: number, y: number) => Point,
    private readonly onPinch: (p: Pinch) => void,
    /** False while a removal runs: fingers still pan and zoom. */
    private readonly canDraw: () => boolean = () => true,
  ) {}

  /** The stroke being drawn, for the live preview. */
  get current(): Stroke | null {
    return this.stroke?.stroke ?? null;
  }

  down(id: number, x: number, y: number): void {
    this.down_.set(id, [x, y]);
    if (this.down_.size === 1 && !this.pinched) {
      if (this.canDraw()) this.stroke = { id, stroke: { ...this.tool(), points: [this.toImage(x, y)] } };
    } else {
      this.stroke = null;
      this.pinched = true;
    }
  }

  move(id: number, x: number, y: number): void {
    if (!this.down_.has(id)) return;
    const before = this.pair();
    this.down_.set(id, [x, y]);
    if (this.stroke?.id === id) this.stroke.stroke.points.push(this.toImage(x, y));
    const after = this.pair();
    if (before && after) {
      this.onPinch({
        dx: after.x - before.x,
        dy: after.y - before.y,
        factor: before.apart > 0 ? after.apart / before.apart : 1,
        x: after.x,
        y: after.y,
      });
    }
  }

  /** The finished stroke, if this pointer drew one. */
  up(id: number): Stroke | null {
    if (!this.down_.delete(id)) return null;
    const done = this.stroke?.id === id ? this.stroke.stroke : null;
    if (done) this.stroke = null;
    if (this.down_.size === 0) this.pinched = false;
    return done;
  }

  cancel(): void {
    this.down_.clear();
    this.stroke = null;
    this.pinched = false;
  }

  private pair() {
    if (this.down_.size !== 2) return null;
    const [a, b] = [...this.down_.values()] as [Point, Point];
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, apart: Math.hypot(a[0] - b[0], a[1] - b[1]) };
  }
}
