// splat_cleanup as an engine job: validate the file, then cut it down (see splat/cleanup.ts). CPU only, needs no photos
// and no GPU, so it runs today on any splat .ply the user opens; the HQ training job will put its own steps in front.
import { cleanupSplats, type CleanupOptions } from "../splat/cleanup";
import { readSplatPly, writeSplatPly } from "../splat/ply";
import type { JobSpec } from "./engine";

export function splatCleanupJob(id: string, ply: Uint8Array, options: CleanupOptions, key = "splat_cleanup"): JobSpec {
  return {
    id,
    kind: "splat_cleanup",
    key,
    steps: [
      {
        id: "parse",
        deps: [],
        async run({ progress }) {
          readSplatPly(ply); // throws ply_invalid / ply_unsupported / ply_too_large
          progress(1);
          return ply;
        },
      },
      {
        id: "clean",
        deps: ["parse"],
        async run({ inputs, progress }) {
          const { splats } = cleanupSplats(readSplatPly(inputs.parse!), options);
          progress(1);
          return writeSplatPly(splats);
        },
      },
    ],
  };
}
