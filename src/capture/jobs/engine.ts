// Job engine for the long (HQ) jobs of 3D Capture: a list of steps with dependencies, run one at a time (one GPU,
// ADR-0015), each step's output saved to a checkpoint store BEFORE the step is marked done, so a reload or a crash
// resumes from the first step without a checkpoint (ADR-0021). Pure TypeScript: the stores are interfaces, the
// real ones (OPFS + IndexedDB) plug in later. Fast 3D does not use this; it keeps its Phase 1 queue.

export type JobState = "queued" | "running" | "succeeded" | "failed" | "cancelling" | "cancelled" | "interrupted" | "retrying";
export type StepState = "pending" | "running" | "succeeded" | "failed";

export interface StepRecord {
  state: StepState;
  attempt: number;
}
export interface JobRecord {
  id: string;
  kind: string;
  key: string;
  state: JobState;
  steps: Record<string, StepRecord>;
  /** Closed error code of the last failure. */
  error?: string;
}

export interface StepContext {
  /** Output of each dependency, by step id. */
  inputs: Record<string, Uint8Array>;
  /** 1 on the first try; 2 on the single automatic retry (the step may use less memory then). */
  attempt: number;
  signal: AbortSignal;
  /** 0..1 inside this step. */
  progress(fraction: number): void;
}
export interface StepDef {
  id: string;
  deps: string[];
  run(ctx: StepContext): Promise<Uint8Array>;
}
export interface JobSpec {
  id: string;
  kind: string;
  key: string;
  steps: StepDef[];
}

export type JobEvent = { seq: number; ts: number } & (
  | { type: "job"; state: JobState; error?: string }
  | { type: "step"; step: string; state: StepState; attempt: number }
  | { type: "progress"; step: string; fraction: number; overall: number }
);

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export interface CheckpointStore {
  put(jobId: string, stepId: string, data: Uint8Array): Promise<void>;
  get(jobId: string, stepId: string): Promise<Uint8Array | undefined>;
}
export interface MetaStore {
  load(jobId: string): Promise<JobRecord | undefined>;
  save(rec: JobRecord): Promise<void>;
  list(): Promise<JobRecord[]>;
}

/** In-memory stores for tests (and as the shape the OPFS/IndexedDB ones must have). */
export function memoryStores() {
  const blobs = new Map<string, Uint8Array>();
  const recs = new Map<string, JobRecord>();
  const k = (j: string, s: string) => `${j}/${s}`;
  const store: CheckpointStore & { delete(jobId: string, stepId: string): void } = {
    async put(j, s, d) {
      blobs.set(k(j, s), d);
    },
    async get(j, s) {
      return blobs.get(k(j, s));
    },
    delete(j, s) {
      blobs.delete(k(j, s));
    },
  };
  const meta: MetaStore = {
    async load(id) {
      const r = recs.get(id);
      return r && structuredClone(r);
    },
    async save(r) {
      recs.set(r.id, structuredClone(r));
    },
    async list() {
      return [...recs.values()].map((r) => structuredClone(r));
    },
  };
  return { store, meta };
}

/** Steps in an order where each comes after its dependencies; ties keep the given order. */
export function topoOrder(steps: readonly StepDef[]): StepDef[] {
  const byId = new Map<string, StepDef>();
  for (const s of steps) {
    if (byId.has(s.id)) throw new Error(`duplicate step ${s.id}`);
    byId.set(s.id, s);
  }
  for (const s of steps) for (const d of s.deps) if (!byId.has(d)) throw new Error(`unknown dependency ${d} of ${s.id}`);
  const out: StepDef[] = [];
  const state = new Map<string, 1 | 2>(); // 1 = visiting, 2 = done
  const visit = (s: StepDef) => {
    const st = state.get(s.id);
    if (st === 2) return;
    if (st === 1) throw new Error(`cycle through ${s.id}`);
    state.set(s.id, 1);
    for (const d of s.deps) visit(byId.get(d)!);
    state.set(s.id, 2);
    out.push(s);
  };
  for (const s of steps) visit(s);
  return out;
}

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

/** sha256(kind + params + input hashes), hex. Same request = same key = same cached result. */
export async function idempotencyKey(kind: string, params: unknown, inputHashes: readonly string[]): Promise<string> {
  const bytes = new TextEncoder().encode(stable({ kind, params, inputs: inputHashes }));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Failures worth one automatic retry; everything else (oom, corrupt, unsupported, quota...) is final. */
const TRANSIENT = new Set(["gpu_lost", "model_fetch", "worker_crash"]);
const PROGRESS_EVERY_MS = 100;

export interface RunDeps {
  store: CheckpointStore;
  meta: MetaStore;
  signal?: AbortSignal;
  onEvent?: (e: JobEvent) => void;
  now?: () => number;
}

function codeOf(e: unknown): string {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === "string" ? c : "internal";
}

/** Runs (or resumes) a job. Resolves with the final record; never throws for a step failure or a cancel. */
export async function runJob(spec: JobSpec, deps: RunDeps): Promise<JobRecord> {
  const { store, meta } = deps;
  const now = deps.now ?? Date.now;
  const signal = deps.signal ?? new AbortController().signal;
  const order = topoOrder(spec.steps);
  let seq = 0;
  const emit = (e: DistributiveOmit<JobEvent, "seq" | "ts">) => deps.onEvent?.({ ...e, seq: ++seq, ts: now() } as JobEvent);

  const rec: JobRecord = (await meta.load(spec.id)) ?? { id: spec.id, kind: spec.kind, key: spec.key, state: "queued", steps: {} };
  rec.key = spec.key;
  delete rec.error;
  for (const s of order) rec.steps[s.id] ??= { state: "pending", attempt: 0 };
  const setJob = async (state: JobState, error?: string) => {
    rec.state = state;
    if (error) rec.error = error;
    else delete rec.error;
    await meta.save(rec);
    emit({ type: "job", state, ...(error ? { error } : {}) });
  };
  const outputs = new Map<string, Uint8Array>();
  await setJob("running");

  let lastProgress = -Infinity;
  for (let i = 0; i < order.length; i++) {
    const s = order[i]!;
    const sr = rec.steps[s.id]!;
    if (signal.aborted) {
      await setJob("cancelled");
      return rec;
    }
    // A step marked succeeded counts only if its blob is still there.
    if (sr.state === "succeeded") {
      const blob = await store.get(spec.id, s.id);
      if (blob) {
        outputs.set(s.id, blob);
        continue;
      }
      sr.state = "pending";
    }
    const inputs: Record<string, Uint8Array> = {};
    for (const d of s.deps) inputs[d] = outputs.get(d)!;
    let result: Uint8Array | undefined;
    let failure: string | undefined;
    for (let attempt = 1; attempt <= 2; attempt++) {
      sr.state = "running";
      sr.attempt = attempt;
      await meta.save(rec);
      emit({ type: "step", step: s.id, state: "running", attempt });
      const progress = (f: number) => {
        const fraction = Math.min(1, Math.max(0, f));
        const t = now();
        if (fraction < 1 && t - lastProgress < PROGRESS_EVERY_MS) return;
        lastProgress = t;
        emit({ type: "progress", step: s.id, fraction, overall: (i + fraction) / order.length });
      };
      try {
        result = await s.run({ inputs, attempt, signal, progress });
        failure = undefined;
        break;
      } catch (e) {
        failure = codeOf(e);
        if (signal.aborted) break;
        if (!TRANSIENT.has(failure) || attempt === 2) break;
        await setJob("retrying", failure);
        await setJob("running");
      }
    }
    if (signal.aborted) {
      sr.state = "pending";
      await setJob("cancelled");
      return rec;
    }
    if (failure !== undefined || !result) {
      sr.state = "failed";
      emit({ type: "step", step: s.id, state: "failed", attempt: sr.attempt });
      await setJob("failed", failure ?? "internal");
      return rec;
    }
    await store.put(spec.id, s.id, result); // blob first, mark second
    sr.state = "succeeded";
    await meta.save(rec);
    outputs.set(s.id, result);
    emit({ type: "step", step: s.id, state: "succeeded", attempt: sr.attempt });
    emit({ type: "progress", step: s.id, fraction: 1, overall: (i + 1) / order.length });
  }
  await setJob("succeeded");
  return rec;
}

/** On app start: a job still "running" whose lock nobody holds was cut off (tab closed, crash). */
export async function recoverInterrupted(meta: MetaStore, isHeld: (jobId: string) => Promise<boolean>): Promise<string[]> {
  const changed: string[] = [];
  for (const r of await meta.list()) {
    if (r.state !== "running" || (await isHeld(r.id))) continue;
    r.state = "interrupted";
    for (const s of Object.values(r.steps)) if (s.state === "running") s.state = "pending";
    await meta.save(r);
    changed.push(r.id);
  }
  return changed;
}
