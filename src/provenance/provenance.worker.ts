/// <reference lib="webworker" />
// Content Credentials verification, in its own worker and wasm package: loaded only when the inspector opens.
import { MAX_FILE_BYTES } from "../state";
import type { RpcRequest, RpcResponse } from "../rpc/client";

// The package is optional (releases before v0.2.0 have none): import.meta.glob resolves to nothing instead of
// failing the build when vendor/provenance is absent, and the inspector then shows presence only.
const PKG = "../../vendor/provenance/image_forge_provenance.js";
type Pkg = typeof import("../../vendor/provenance/image_forge_provenance.js");
const loader = import.meta.glob<Pkg>("../../vendor/provenance/image_forge_provenance.js")[PKG];

let ready: Promise<Pkg> | null = null;
const codeOf = (e: unknown): string => (e instanceof Error && /^[a-z_]{3,32}$/.test(e.message) ? e.message : "corrupt");

self.onmessage = async (e: MessageEvent<RpcRequest>) => {
  const { id, payload } = e.data;
  const reply = (r: RpcResponse) => (self as unknown as Worker).postMessage(r);
  let pkg: Pkg;
  try {
    if (!loader) throw new Error("unavailable");
    ready ??= loader().then(async (m) => {
      await m.default();
      return m;
    });
    pkg = await ready;
  } catch {
    ready = null;
    reply({ id, ok: false, code: "worker_crashed" });
    return;
  }
  try {
    const { file } = payload as { file: File };
    if (file.size > MAX_FILE_BYTES) throw new Error("too_large");
    reply({ id, ok: true, value: pkg.verifyProvenance(new Uint8Array(await file.arrayBuffer())) });
  } catch (err) {
    reply({ id, ok: false, code: codeOf(err) });
  }
};
