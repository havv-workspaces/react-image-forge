const MAX_STEPS = 100;

export interface HistoryOptions {
  /** Changes of the same control within this many ms are one step (dragging a slider). */
  groupMs?: number;
  now?: () => number;
}

/**
 * Undo/redo over whole states (the editor's controls are small, so each step is a snapshot). Changes to one control
 * in quick succession merge into a single step; a new change after an undo discards the redo steps; at most
 * 100 steps are kept. States are compared by value.
 */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private present: T;
  private lastKey: string | null = null;
  private lastAt = 0;
  private readonly groupMs: number;
  private readonly now: () => number;

  constructor(initial: T, opts: HistoryOptions = {}) {
    this.present = initial;
    this.groupMs = opts.groupMs ?? 600;
    this.now = opts.now ?? (() => Date.now());
  }

  get current(): T {
    return this.present;
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Starts again from `state` with nothing to undo or redo. */
  reset(state: T): void {
    this.past = [];
    this.future = [];
    this.present = state;
    this.lastKey = null;
  }

  /** The state after a change made through the control `key`. */
  record(next: T, key: string): void {
    if (JSON.stringify(next) === JSON.stringify(this.present)) return;
    const t = this.now();
    const merge = this.lastKey === key && t - this.lastAt <= this.groupMs && this.past.length > 0 && this.future.length === 0;
    if (!merge) {
      this.past.push(this.present);
      if (this.past.length > MAX_STEPS) this.past.shift();
    }
    this.future = [];
    this.present = next;
    this.lastKey = key;
    this.lastAt = t;
  }

  undo(): T {
    const prev = this.past.pop();
    if (prev === undefined) return this.present;
    this.future.push(this.present);
    this.present = prev;
    this.lastKey = null;
    return prev;
  }

  redo(): T {
    const next = this.future.pop();
    if (next === undefined) return this.present;
    this.past.push(this.present);
    this.present = next;
    this.lastKey = null;
    return next;
  }
}
