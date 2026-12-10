// ONNX Runtime sessions, one per model, created on first use and dropped when a run fails (a lost GPU device
// leaves the session unusable), so the next job starts from a fresh one. `ort` is injected: the worker passes the
// self-hosted module, tests pass a fake.
import type { Runtime } from "./ort-runtime";

export interface TensorLike {
  data: Float32Array;
  dims: readonly number[];
}
export interface SessionLike {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, TensorLike>>;
  release(): Promise<void>;
}
export interface OrtLike {
  env: { wasm: { wasmPaths: string; numThreads: number } };
  Tensor: new (type: "float32", data: Float32Array, dims: readonly number[]) => unknown;
  InferenceSession: { create(bytes: Uint8Array, options: { executionProviders: string[]; graphOptimizationLevel?: string }): Promise<SessionLike> };
}

export class SessionCache {
  private sessions = new Map<string, Promise<SessionLike>>();

  constructor(
    private ort: OrtLike,
    private runtime: Runtime,
    /** The verified bytes of a model (cache.ts `loadModel`). */
    private loadBytes: (id: string) => Promise<ArrayBuffer>,
    /** Models that must not be resident together (e.g. the two background models): asking for one releases the others. */
    private exclusive: readonly (readonly string[])[] = [],
  ) {
    ort.env.wasm.wasmPaths = "/ort/";
    ort.env.wasm.numThreads = runtime.threads;
  }

  private session(id: string): Promise<SessionLike> {
    let s = this.sessions.get(id);
    if (!s) {
      // a session of the same group is dropped first: the larger one holds hundreds of MB of wasm or GPU memory
      for (const group of this.exclusive) {
        if (!group.includes(id)) continue;
        for (const other of group) {
          const old = this.sessions.get(other);
          if (other === id || !old) continue;
          this.sessions.delete(other);
          void old.then((x) => x.release()).catch(() => undefined);
        }
      }
      s = (async () => {
        const bytes = new Uint8Array(await this.loadBytes(id));
        return this.ort.InferenceSession.create(bytes, { executionProviders: [...this.runtime.providers], graphOptimizationLevel: "all" });
      })();
      this.sessions.set(id, s);
      // a load that fails leaves nothing behind: the next call tries again
      s.catch(() => this.sessions.delete(id));
    }
    return s;
  }

  /** Loads the model and builds its session now, so the first job does not pay for it. */
  async warm(id: string): Promise<void> {
    await this.session(id);
  }

  async run(id: string, data: Float32Array, dims: readonly number[]): Promise<TensorLike> {
    const session = await this.session(id); // model_unavailable / model_corrupt pass through
    try {
      const out = await session.run({ [session.inputNames[0]!]: new this.ort.Tensor("float32", data, dims) });
      const first = out[session.outputNames[0]!];
      if (!first) throw new Error("no output");
      return { data: first.data, dims: first.dims };
    } catch {
      this.sessions.delete(id);
      await session.release().catch(() => undefined);
      throw new Error("ai_failed");
    }
  }

  async dispose(): Promise<void> {
    const all = [...this.sessions.values()];
    this.sessions.clear();
    await Promise.all(all.map((p) => p.then((s) => s.release()).catch(() => undefined)));
  }
}
