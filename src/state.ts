import { KEEP, resolveKeep } from "./formats";
import { isIdentity, sanitize, type Recipe } from "./editor/recipe";
import type { ConvertResult } from "./forge/types";

/** Same limit as core: larger files are refused from `File.size` and never read. */
export const MAX_FILE_BYTES = 52_428_800;

/** Which area a picture belongs to: the Convert list or the Edit list (absent = Convert). */
export type Origin = "convert" | "edit";

export type RowStatus = "queued" | "working" | "done" | "error";

export type Row = {
  id: string;
  file: File;
  /** Source format guessed from extension/MIME, for display only (the worker sniffs magic bytes). */
  src?: string;
  target: string;
  /** "edit" for pictures dropped in the Edit area; absent for Convert. */
  origin?: "edit";
  status: RowStatus;
  result?: ConvertResult;
  outName?: string;
  startedAt?: number;
  /** Non-destructive edits applied by the converter (the editor sets them; absent = none). */
  recipe?: Recipe;
  /** The recipe changed while the row was converting: it is converted again when that run ends. */
  recipeStale?: true;
};

export type Action =
  | { type: "add"; files: File[]; target: string; origin?: "edit"; recipes?: (Recipe | null | undefined)[] }
  | { type: "setRecipe"; id: string; recipe: Recipe }
  | { type: "setTarget"; id: string | "all"; target: string; origin?: Origin }
  | { type: "start"; id: string; at?: number }
  | { type: "finish"; id: string; result: ConvertResult; outName?: string }
  | { type: "remove"; id: string }
  | { type: "clear"; origin?: Origin };

const EXT_TO_FORMAT: Record<string, string> = {
  jpg: "jpeg", jpeg: "jpeg", jpe: "jpeg", jfif: "jpeg", png: "png", webp: "webp", avif: "avif",
  gif: "gif", bmp: "bmp", ico: "ico", tif: "tiff", tiff: "tiff", tga: "tga", qoi: "qoi",
  pnm: "pnm", pbm: "pnm", pgm: "pnm", ppm: "pnm", svg: "svg",
};
const MIME_TO_FORMAT: Record<string, string> = {
  "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp", "image/avif": "avif", "image/gif": "gif",
  "image/bmp": "bmp", "image/x-icon": "ico", "image/vnd.microsoft.icon": "ico", "image/tiff": "tiff",
  "image/x-tga": "tga", "image/svg+xml": "svg",
};

/** Display-only guess; undefined when unknown. */
export function guessFormat(file: File): string | undefined {
  const dot = file.name.lastIndexOf(".");
  const ext = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  return EXT_TO_FORMAT[ext] ?? MIME_TO_FORMAT[file.type.toLowerCase()];
}

let counter = 0;
const newId = (): string => `r${++counter}`;

const originOf = (r: Row): Origin => r.origin ?? "convert";
const concrete = (target: string, src: string | undefined): string => (target === KEEP ? resolveKeep(src) : target);
/** A row that is converted again from scratch: only what identifies it and what the user chose is kept. */
const requeued = (r: Row, target: string, recipe?: Recipe): Row => ({ id: r.id, file: r.file, src: r.src, target, ...(r.origin ? { origin: r.origin } : {}), status: "queued", ...(recipe ? { recipe } : {}) });

const isTooLarge = (r: Row): boolean => r.result?.ok === false && r.result.code === "too_large";

export function rowsReducer(rows: Row[], action: Action): Row[] {
  switch (action.type) {
    case "add": {
      const added = action.files.map((file, i): Row => {
        const recipe = action.recipes?.[i];
        const src = guessFormat(file);
        const base = { id: newId(), file, src, target: concrete(action.target, src), ...(action.origin ? { origin: action.origin } : {}), ...(recipe ? { recipe } : {}) };
        return file.size > MAX_FILE_BYTES
          ? { ...base, status: "error", result: { ok: false, code: "too_large" } }
          : { ...base, status: "queued" };
      });
      return [...rows, ...added];
    }
    case "setTarget": {
      if (action.id === "all") {
        return rows.map((r) => {
          const target = concrete(action.target, r.src);
          return r.status === "queued" && r.target !== target && (action.origin === undefined || originOf(r) === action.origin) ? { ...r, target } : r;
        });
      }
      return rows.map((r) => {
        const target = concrete(action.target, r.src);
        if (r.id !== action.id || r.status === "working" || isTooLarge(r) || r.target === target) return r;
        return requeued(r, target, r.recipe);
      });
    }
    case "setRecipe": {
      const next = sanitize(action.recipe);
      const wanted = isIdentity(next) ? undefined : next;
      const row = rows.find((r) => r.id === action.id);
      if (!row || isTooLarge(row) || JSON.stringify(row.recipe) === JSON.stringify(wanted)) return rows;
      return rows.map((r) => {
        if (r.id !== action.id) return r;
        const { recipe: _old, recipeStale: _stale, ...rest } = r;
        const withRecipe = wanted ? { ...rest, recipe: wanted } : rest;
        if (r.status === "working") return { ...withRecipe, recipeStale: true as const };
        if (r.status === "queued") return withRecipe;
        return requeued(r, r.target, wanted);
      });
    }
    case "start":
      return rows.map((r) => (r.id === action.id && r.status === "queued" ? { ...r, status: "working", startedAt: action.at } : r));
    case "finish": {
      if (!rows.some((r) => r.id === action.id)) return rows;
      return rows.map((r) => {
        if (r.id !== action.id) return r;
        if (r.recipeStale) {
          // the edits changed while this ran: this result is for the old recipe, convert again
          const { recipeStale: _s, result: _r, outName: _o, startedAt: _t, ...rest } = r;
          return { ...rest, status: "queued" };
        }
        return action.result.ok
          ? { ...r, status: "done", result: action.result, outName: action.outName }
          : { ...r, status: "error", result: action.result, outName: undefined };
      });
    }
    case "remove":
      return rows.filter((r) => r.id !== action.id);
    case "clear":
      return action.origin === undefined ? [] : rows.filter((r) => originOf(r) !== action.origin);
  }
}
