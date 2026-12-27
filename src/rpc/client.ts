export interface RpcRequest {
  id: number;
  op: string;
  payload: unknown;
}

export type RpcResponse = { id: number; ok: true; value: unknown } | { id: number; ok: false; code: string };

export type RpcResult<T> = { ok: true; value: T } | { ok: false; code: string };

export interface RpcWorkerLike {
  postMessage(msg: RpcRequest, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((e: { data: RpcResponse }) => void) | null;
  onerror: (() => void) | null;
}

interface Call {
  id: number;
  op: string;
  payload: unknown;
  transfer: Transferable[];
  resolve: (r: RpcResult<never>) => void;
}

/** One worker, one call at a time, in order; a timeout or crash replaces the worker and fails only that call. */
export class RpcClient {
  private worker: RpcWorkerLike | null = null;
  private readonly queue: Call[] = [];
  private active: Call | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private nextId = 0;

  constructor(
    private readonly makeWorker: () => RpcWorkerLike,
    private readonly timeoutMs = 60_000,
  ) {}

  call<T>(op: string, payload: unknown, transfer: Transferable[] = []): Promise<RpcResult<T>> {
    return new Promise((resolve) => {
      this.queue.push({ id: ++this.nextId, op, payload, transfer, resolve: resolve as (r: RpcResult<never>) => void });
      this.pump();
    });
  }

  /** Ends the worker: the running call and those waiting answer `aborted`, the next one starts afresh. */
  reset(): void {
    const waiting = this.queue.splice(0);
    this.restart("aborted");
    for (const call of waiting) call.resolve({ ok: false, code: "aborted" });
  }

  private pump(): void {
    if (this.active) return;
    const call = this.queue.shift();
    if (!call) return;
    let worker: RpcWorkerLike;
    try {
      worker = this.worker ?? this.create();
    } catch {
      call.resolve({ ok: false, code: "worker_crashed" });
      this.pump();
      return;
    }
    this.active = call;
    this.timer = setTimeout(() => this.restart("worker_timeout"), this.timeoutMs);
    worker.postMessage({ id: call.id, op: call.op, payload: call.payload }, call.transfer);
  }

  private create(): RpcWorkerLike {
    const w = this.makeWorker();
    w.onmessage = (e) => this.answer(e.data);
    w.onerror = () => this.restart("worker_crashed");
    this.worker = w;
    return w;
  }

  private answer(res: RpcResponse): void {
    const call = this.active;
    if (!call || call.id !== res.id) return;
    clearTimeout(this.timer);
    this.active = null;
    call.resolve(res.ok ? { ok: true, value: res.value as never } : { ok: false, code: res.code });
    this.pump();
  }

  private restart(code: string): void {
    const call = this.active;
    this.worker?.terminate();
    this.worker = null;
    clearTimeout(this.timer);
    this.active = null;
    call?.resolve({ ok: false, code });
    this.pump();
  }
}
