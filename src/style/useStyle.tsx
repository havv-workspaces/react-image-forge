// The Style tab's open picture, kept above the tabs. A model style asks the AI worker for its planes (which are kept,
// so a brush or line change runs no model again); the style worker makes the look; the strength only mixes.
import { saveBlob } from "@workspaces/shared";
import { requestPersistence } from "@workspaces/shared/ml";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { prefetchModel, styleModel } from "../ai/api";
import type { AiProgress, AiResult } from "../ai/client";
import { purgeHalfModels } from "../ai/modelLock";
import { STYLE_MODELS } from "../ai/models";
import { LatestRunner } from "../lib/latest";
import { decodeToPng, encodePng } from "../lib/raster";
import { MAX_FILE_BYTES } from "../state";
import { renderStyle, stopRender } from "./api";
import { mix } from "./compose";
import { firstFrame, type Frame } from "./frame";
import type { StyleOutput, StyleRequest } from "./run-model";
import { isSaved } from "./saved";
import { plan, type Wanted } from "./schedule";
import { DEFAULT_OPTIONS, modelInputSize, signature, styleSpec, STYLES, workingSize, type Size, type StyleId, type StyleOptions } from "./styles";

const MAX_PIXELS = 16_000_000;
/** Plane sets kept for the open picture. */
const KEPT_PLANES = 6;

export interface StylePicture {
  name: string;
  bitmap: ImageBitmap;
  width: number;
  height: number;
}
export interface StyleResult {
  signature: string;
  style: StyleId;
  width: number;
  height: number;
  /** What the strength mixes from, and the look. */
  base: Uint8ClampedArray;
  rgba: Uint8ClampedArray;
}
export type StyleBusy = { phase: "waiting" } | { phase: "download"; loaded: number; total: number; cached: boolean } | { phase: "run" };

type Outcome = { result?: StyleResult; code?: string };

interface Job {
  picture: StylePicture;
  style: StyleId;
  options: StyleOptions;
}

async function read(file: File): Promise<StylePicture> {
  if (file.size > MAX_FILE_BYTES) throw new Error("too_large");
  // applies the photo's EXIF rotation; what the browser cannot read (TIFF, TGA, QOI, PNM) goes through the converter
  const bitmap = await createImageBitmap(file).catch(async () => {
    const r = await decodeToPng(file);
    if (!r.ok) throw new Error("corrupt");
    return createImageBitmap(r.value);
  });
  if (bitmap.width * bitmap.height > MAX_PIXELS) {
    bitmap.close();
    throw new Error("ai_too_large");
  }
  return { name: file.name, bitmap, width: bitmap.width, height: bitmap.height };
}

/** The picture's pixels at `size`. A portrait is its square, on white. */
function pixelsFor({ picture, style, options }: Job, { width, height }: Size): { rgba: Uint8ClampedArray; width: number; height: number } {
  const frame = style === "portrait" ? (options.frame ?? firstFrame(picture.width, picture.height)) : null;
  const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("ai_failed");
  ctx.imageSmoothingQuality = "high";
  if (frame) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(picture.bitmap, frame.x, frame.y, frame.side, frame.side, 0, 0, width, height);
  } else ctx.drawImage(picture.bitmap, 0, 0, width, height);
  return { rgba: ctx.getImageData(0, 0, width, height).data, width, height };
}

const planesKey = (job: Job): string => {
  const model = styleSpec(job.style).model!;
  if (model === "painter") return `${model}|${job.options.painting}`;
  if (model === "portrait") return `${model}|${signature("portrait", job.options)}`;
  return model;
};

/** A model download on its way: it belongs to no picture, so another picture or a code look leaves it running. */
interface Fetching {
  id: (typeof STYLE_MODELS)[keyof typeof STYLE_MODELS]["id"];
  ctl: AbortController;
  done: Promise<AiResult<unknown>>;
  last?: AiProgress;
}

const wanted = (job: Job): Wanted => {
  const model = styleSpec(job.style).model;
  return { style: job.style, key: model ? planesKey(job) : null, model: model ? STYLE_MODELS[model].id : undefined };
};

const codeOf = (e: unknown): string => (e instanceof Error && /^[a-z_]{3,32}$/.test(e.message) ? e.message : "ai_failed");

function useStyleState() {
  const [picture, setPicture] = useState<StylePicture | null>(null);
  const [style, setStyle] = useState<StyleId | null>(null);
  const [options, setOptions] = useState<StyleOptions>(DEFAULT_OPTIONS);
  const [result, setResult] = useState<StyleResult | null>(null);
  const [busy, setBusy] = useState<StyleBusy | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Which models are on this device; null until looked up. */
  const [saved, setSaved] = useState<ReadonlySet<string> | null>(null);
  const planes = useRef(new Map<string, StyleOutput>());
  const control = useRef<AbortController | null>(null);
  const chosen = useRef(0);
  /** What the runner is working on. */
  const active = useRef<Wanted | null>(null);
  /** Models the user agreed to download. */
  const agreed = useRef(new Set<string>());
  const fetching = useRef<Fetching | null>(null);
  /** Shows the download's progress while a run waits for it. */
  const onFetch = useRef<((p: AiProgress) => void) | null>(null);
  const state = useRef({ picture, style, options, saved, result });
  state.current = { picture, style, options, saved, result };

  const lookUp = useCallback(async () => {
    const storage = typeof caches === "undefined" ? undefined : caches;
    const ids = Object.values(STYLE_MODELS).map((m) => m.id);
    const found = await Promise.all(ids.map((id) => isSaved(id, storage)));
    setSaved(new Set(ids.filter((_, i) => found[i])));
  }, []);
  useEffect(() => void lookUp(), [lookUp]);

  /** The download of a model: the one under way, or a new one that replaces the download of another model. */
  const fetchModel = (id: Fetching["id"]): Fetching => {
    if (fetching.current?.id === id) return fetching.current;
    if (fetching.current) {
      fetching.current.ctl.abort();
      void purgeHalfModels();
    }
    const ctl = new AbortController();
    const next: Fetching = { id, ctl, done: Promise.resolve({ ok: false, code: "aborted" }) };
    fetching.current = next;
    next.done = prefetchModel(id, {
      signal: ctl.signal,
      onProgress: (p) => {
        next.last = p;
        onFetch.current?.(p);
      },
    }).then((r) => {
      if (fetching.current === next) fetching.current = null;
      if (r.ok) {
        void requestPersistence(navigator.storage);
        void lookUp();
      }
      return r;
    });
    return next;
  };

  /** The model's planes for a job: kept ones, or a download and a run. */
  const planesFor = async (job: Job, signal: AbortSignal): Promise<StyleOutput> => {
    const model = STYLE_MODELS[styleSpec(job.style).model!];
    const key = planesKey(job);
    const kept = planes.current.get(key);
    if (kept) return kept;
    setBusy({ phase: "waiting" });
    const onProgress = (p: AiProgress) => {
      if (!signal.aborted && p.phase === "download") setBusy({ phase: "download", loaded: p.loaded, total: p.total, cached: p.cached === true });
    };
    const download = fetchModel(model.id);
    onFetch.current = onProgress;
    if (download.last) onProgress(download.last);
    // a run that is given up stops waiting; the download goes on
    const warm = await Promise.race([download.done, new Promise<AiResult<unknown>>((resolve) => signal.addEventListener("abort", () => resolve({ ok: false, code: "aborted" }), { once: true }))]);
    if (!warm.ok || signal.aborted) throw new Error(warm.ok ? "aborted" : warm.code);
    setBusy({ phase: "run" });
    const base = pixelsFor(job, modelInputSize(job.style, job.picture.width, job.picture.height));
    let request: StyleRequest;
    if (job.style === "painter") {
      const file = await fetch(`/styles/${job.options.painting}.bin`, { signal }).catch(() => null);
      if (!file?.ok) throw new Error("model_unavailable");
      request = { ...base, model: "painter", vectors: new Float32Array(await file.arrayBuffer()) };
    } else request = { ...base, model: styleSpec(job.style).model as Exclude<StyleRequest["model"], "painter"> };
    const out = await styleModel(request, { signal });
    if (!out.ok || signal.aborted) throw new Error(out.ok ? "aborted" : out.code);
    planes.current.set(key, out.value);
    if (planes.current.size > KEPT_PLANES) planes.current.delete(planes.current.keys().next().value!);
    return out.value;
  };

  const runner = useRef<LatestRunner<Job, Outcome> | null>(null);
  runner.current ??= new LatestRunner(
    async (job: Job): Promise<Outcome> => {
      const ctl = new AbortController();
      control.current = ctl;
      active.current = wanted(job);
      try {
        const model = styleSpec(job.style).model;
        const made = model ? await planesFor(job, ctl.signal) : undefined;
        if (ctl.signal.aborted) throw new Error("aborted");
        setBusy({ phase: "run" });
        const base = pixelsFor(job, workingSize(job.style, job.picture.width, job.picture.height));
        const r = await renderStyle({ style: job.style, ...base, planes: made, options: job.options });
        if (!r.ok) throw new Error(r.code);
        return { result: { signature: signature(job.style, job.options), style: job.style, width: base.width, height: base.height, base: base.rgba, rgba: r.value } };
      } catch (e) {
        return { code: ctl.signal.aborted ? "aborted" : codeOf(e) };
      } finally {
        if (control.current === ctl) active.current = null;
      }
    },
    (_key, job, done) => {
      setBusy(null);
      if (job.picture !== state.current.picture) return;
      if (done.result) setResult(done.result);
      else if (done.code !== "aborted") setError(done.code!);
    },
  );

  /** Ends whatever runs: its result is never shown. */
  const halt = useCallback(() => {
    runner.current!.forget("one");
    control.current?.abort();
    control.current = null;
    active.current = null;
    stopRender();
    setBusy(null);
  }, []);

  /** The user's Cancel: a download they stopped is asked for again, never started on its own. */
  const cancel = useCallback(() => {
    const model = active.current?.model;
    if (model && !state.current.saved?.has(model)) agreed.current.delete(model);
    halt();
    // only Cancel throws a download away
    if (model && fetching.current?.id === model) {
      fetching.current.ctl.abort();
      fetching.current = null;
      void purgeHalfModels();
    }
  }, [halt]);

  /** Makes the chosen look now; `download` agrees to fetch a model that is not on the device. */
  const start = useCallback((next: { style?: StyleId; options?: StyleOptions; download?: boolean }) => {
    const { picture, saved, result } = state.current;
    const id = next.style ?? state.current.style;
    const opts = next.options ?? state.current.options;
    setError(null);
    if (!picture || !id) return;
    if (result?.signature === signature(id, opts)) return halt();
    const job = { picture, style: id, options: opts };
    const target = wanted(job);
    if (next.download && target.model) agreed.current.add(target.model);
    const how = plan(target, active.current, { saved, agreed: agreed.current, kept: (k) => planes.current.has(k), download: next.download === true });
    if (how === "wait") return halt();
    if (how === "restart") halt();
    runner.current!.request("one", job);
  }, [halt]);

  // a choice made while the saved models were still being looked up runs once they are known
  const looked = saved !== null;
  useEffect(() => {
    if (looked && state.current.style && !state.current.result && !active.current) start({});
  }, [looked, start]);

  const open = useCallback(
    async (file: File) => {
      const n = ++chosen.current;
      setError(null);
      try {
        const next = await read(file);
        if (n !== chosen.current) return next.bitmap.close();
        halt();
        planes.current.clear();
        const old = state.current.picture;
        setPicture(next);
        setResult(null);
        const opts = { ...state.current.options, frame: firstFrame(next.width, next.height) };
        setOptions(opts);
        state.current = { ...state.current, picture: next, result: null, options: opts };
        old?.bitmap.close();
        if (state.current.style) start({});
      } catch (e) {
        if (n === chosen.current) setError(codeOf(e));
      }
    },
    [start, halt],
  );

  const choose = useCallback(
    (id: StyleId) => {
      setStyle(id);
      state.current = { ...state.current, style: id };
      const { result, picture } = state.current;
      if (result && result.style !== id) setResult(null);
      if (picture) start({ style: id });
    },
    [start],
  );

  /** A new setting; `run` false keeps the old result shown (a frame still being dragged). */
  const set = useCallback(
    (patch: Partial<StyleOptions>, run = true) => {
      const next = { ...state.current.options, ...patch };
      state.current = { ...state.current, options: next };
      setOptions(next);
      if (run && !("strength" in patch)) start({ options: next });
    },
    [start],
  );

  const apply = useCallback(() => start({ download: true }), [start]);

  const download = useCallback(async () => {
    const { result, picture, options } = state.current;
    if (!result || !picture) return;
    const out = mix(result.base, result.rgba, options.strength);
    const r = await encodePng(out, result.width, result.height);
    if (!r.ok) return setError(r.code);
    const dot = picture.name.lastIndexOf(".");
    saveBlob(r.value, `${(dot > 0 ? picture.name.slice(0, dot) : picture.name) || "image"}.${result.style}.png`);
  }, []);

  useEffect(
    () => () => {
      control.current?.abort();
      fetching.current?.ctl.abort();
    },
    [],
  );

  /** The chosen style needs a download the user has not agreed to yet. */
  const model = style ? styleSpec(style).model : undefined;
  const needsDownload = !!(picture && style && model && saved && !saved.has(STYLE_MODELS[model].id) && !busy && result?.signature !== signature(style, options));
  const stale = !!(picture && style && !busy && result?.signature !== signature(style, options) && !needsDownload);

  return useMemo(
    () => ({ picture, style, options, result, busy, error, needsDownload, stale, open, choose, set, apply, cancel, download, styles: STYLES }),
    [picture, style, options, result, busy, error, needsDownload, stale, open, choose, set, apply, cancel, download],
  );
}

const Ctx = createContext<ReturnType<typeof useStyleState> | null>(null);

export function StyleProvider({ children }: { children: ReactNode }) {
  return <Ctx.Provider value={useStyleState()}>{children}</Ctx.Provider>;
}

export function useStyle(): ReturnType<typeof useStyleState> {
  const v = useContext(Ctx);
  if (!v) throw new Error("StyleProvider is missing");
  return v;
}

export type { Frame };
