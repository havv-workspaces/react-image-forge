// Which ONNX Runtime build and execution providers to use, from what the browser can do. Pure: the worker feeds it
// feature checks. WebGPU needs the JSPI build (Chromium); everything else runs the plain wasm build on the CPU
// ("slower mode"). The two builds are self-hosted under /ort/ (vite-plugin-ort.ts); there is no CDN fallback.

export interface RuntimeEnv {
  webgpu: boolean;
  jspi: boolean;
  isolated: boolean;
  cores: number;
}
export interface Runtime {
  bundle: "jspi" | "wasm";
  providers: ("webgpu" | "wasm")[];
  mode: "gpu" | "cpu";
  threads: number;
}

export function chooseRuntime(env: RuntimeEnv): Runtime {
  const gpu = env.webgpu && env.jspi;
  const cores = Number.isFinite(env.cores) && env.cores >= 1 ? Math.floor(env.cores) : 1;
  return {
    bundle: gpu ? "jspi" : "wasm",
    providers: gpu ? ["webgpu", "wasm"] : ["wasm"],
    mode: gpu ? "gpu" : "cpu",
    threads: env.isolated ? Math.min(4, cores) : 1,
  };
}

/** Where the runtime's loader module lives. */
export const ortUrl = (bundle: Runtime["bundle"]): string => `/ort/ort.${bundle}.min.mjs`;

/** The feature checks, from the worker's global scope. */
export function detectRuntimeEnv(scope: { navigator: { gpu?: unknown; hardwareConcurrency?: number }; crossOriginIsolated?: boolean }): RuntimeEnv {
  return {
    webgpu: scope.navigator.gpu !== undefined,
    jspi: typeof WebAssembly !== "undefined" && "Suspending" in WebAssembly,
    isolated: scope.crossOriginIsolated === true,
    cores: scope.navigator.hardwareConcurrency ?? 1,
  };
}
