import type { Inspection } from "../../vendor/wasm/image_forge_wasm.js";
import { RpcClient, type RpcResult, type RpcWorkerLike } from "../rpc/client";

export type { Inspection };
export interface Provenance {
  state: "none" | "invalid" | "unreadable" | "valid" | "trusted";
  claimGenerator?: string;
  signer?: string;
  signedAt?: string;
  actions: string[];
  aiGenerated: boolean;
}

let meta: RpcClient | null = null;
let hasher: RpcClient | null = null;
let prov: RpcClient | null = null;

const metaClient = () => (meta ??= new RpcClient(() => new Worker(new URL("./meta.worker.ts", import.meta.url), { type: "module" }) as unknown as RpcWorkerLike));
// background duplicate hashing has a worker of its own so a user's Inspect or Strip never waits behind it
const hashClient = () => (hasher ??= new RpcClient(() => new Worker(new URL("./meta.worker.ts", import.meta.url), { type: "module" }) as unknown as RpcWorkerLike));
// created on first use only: the Content Credentials package is about 2 MB of gzip
const provClient = () =>
  (prov ??= new RpcClient(() => new Worker(new URL("../provenance/provenance.worker.ts", import.meta.url), { type: "module" }) as unknown as RpcWorkerLike));

/** What the file declares about itself (EXIF, GPS, XMP, ICC, Content Credentials presence). */
export const inspectFile = (file: File): Promise<RpcResult<Inspection>> => metaClient().call("inspect", { file });

/** The file without personal metadata; the colour profile is kept unless `keepIcc` is false. */
export const stripFile = (file: File, keepIcc = true): Promise<RpcResult<ArrayBuffer>> => metaClient().call("strip", { file, keepIcc });

/** Difference hash (16 hex digits) for duplicate detection. */
export const dhashFile = (file: File): Promise<RpcResult<string>> => hashClient().call("dhash", { file });

/** Verifies Content Credentials offline (the signature and hashes; the signer is not checked against a trust list). */
export const verifyFile = (file: File): Promise<RpcResult<Provenance>> => provClient().call("verify", { file });
