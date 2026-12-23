// image-forge's own offline-shell values (the routing and the build plugin live in @workspaces/shared).
// Also read by vite.config.ts, so it must not have runtime imports.
import type { SwRules } from "@workspaces/shared/sw";
import type { PrecacheRules } from "@workspaces/shared/vite";

export const SW_CACHE_PREFIX = "forge-";

export const IMAGE_FORGE_RULES: SwRules = {
  // hashed build output, the self-hosted ONNX Runtime and the painted backgrounds (stored on first use)
  assetPrefixes: ["/assets/", "/ort/", "/backgrounds/"],
  // the one unhashed file there: a repaint must be seen
  ignorePaths: ["/backgrounds/backgrounds.json"],
};

export const IMAGE_FORGE_PRECACHE: PrecacheRules = {
  exclude: ["brand/mun-favicon.png"],
  // self-hosted ONNX Runtime, the on-device models and the backgrounds: large, fetched when first used
  onDemandDirs: ["ort", "models", "backgrounds"],
  // the Content Credentials verifier and the threads AVIF encoder (its single-thread twin is precached)
  optional: /(^|\/)(image_forge_provenance[^/]*|provenance\.worker-[^/]*|image_forge_avif_mt[^/]*)$/,
};
