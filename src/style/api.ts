// The page's side of the style worker.
import { RpcClient, type RpcResult, type RpcWorkerLike } from "../rpc/client";
import type { RenderRequest } from "./render";

/** Painting a large picture on a slow phone takes minutes. */
const TIMEOUT_MS = 300_000;

let client: RpcClient | null = null;
const style = () => (client ??= new RpcClient(() => new Worker(new URL("./style.worker.ts", import.meta.url), { type: "module" }) as unknown as RpcWorkerLike, TIMEOUT_MS));

export const renderStyle = (req: RenderRequest): Promise<RpcResult<Uint8ClampedArray>> => style().call<Uint8ClampedArray>("render", req);
