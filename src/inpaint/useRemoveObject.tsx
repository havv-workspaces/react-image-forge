// The Remove object tab's open picture, kept above the tabs: opening, removing and downloading. The pixels live in
// the session; the model runs in the AI worker (its queue and GPU lock), one crop after another.
import { purgeIncompleteModels, requestPersistence } from "@workspaces/shared/ml";
import { saveBlob } from "@workspaces/shared";
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { inpaintPatch, prefetchModel } from "../ai/api";
import { INPAINT_MODEL } from "../ai/models";
import { MAX_FILE_BYTES } from "../state";
import { decodeToPng, encodePng } from "../sticker/api";
import { cutPatch, cutSelection, planPatches, WARN_SIDE, type Patch } from "./crop";
import { rasterise, selects, type Stroke } from "./mask";
import { editFrom, EditSession, type PatchEdit } from "./session";

const MAX_PIXELS = 16_000_000;

export interface Picture {
  name: string;
  session: EditSession;
  /** The opened pixels, for "see the original". */
  original: Uint8ClampedArray;
}
export type Busy = { phase: "waiting" } | { phase: "download"; loaded: number; total: number; cached: boolean } | { phase: "run"; done: number; count: number };

async function read(file: File): Promise<Picture> {
  if (file.size > MAX_FILE_BYTES) throw new Error("too_large");
  // applies the photo's EXIF rotation; what the browser cannot read (TIFF, TGA, QOI, PNM) goes through the converter
  const bitmap = await createImageBitmap(file).catch(async () => {
    const r = await decodeToPng(file);
    if (!r.ok) throw new Error("corrupt");
    return createImageBitmap(r.value);
  });
  try {
    const { width, height } = bitmap;
    // refused from its size, before the pixels are read
    if (width * height > MAX_PIXELS) throw new Error("ai_too_large");
    const ctx = new OffscreenCanvas(width, height).getContext("2d");
    if (!ctx) throw new Error("corrupt");
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, width, height);
    return { name: file.name, session: new EditSession(data, width, height), original: data.slice() };
  } finally {
    bitmap.close();
  }
}

const codeOf = (e: unknown): string => (e instanceof Error && /^[a-z_]{3,32}$/.test(e.message) ? e.message : "ai_failed");

function useRemoveObjectState() {
  const [picture, setPicture] = useState<Picture | null>(null);
  const [pending, setPending] = useState<File | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The next Remove goes ahead although the fill will look soft. */
  const [soft, setSoft] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [rev, bump] = useReducer((n: number) => n + 1, 0);
  const pictureRef = useRef(picture);
  pictureRef.current = picture;
  const running = useRef<AbortController | null>(null);
  /** The running removal is downloading the model: stopping it leaves half a download behind. */
  const fetching = useRef(false);
  /** Counts the pictures chosen: only the last one is shown, whichever is decoded first. */
  const chosen = useRef(0);

  /** Ends the running removal, if any; nothing of it is kept. */
  const stop = useCallback(() => {
    if (!running.current) return;
    running.current.abort();
    running.current = null;
    setBusy(null);
    // only our own half download is purged: a queued removal must not delete what another tab's job is fetching
    if (fetching.current) void purgeIncompleteModels(typeof caches === "undefined" ? undefined : caches);
    fetching.current = false;
  }, []);

  const quiet = () => {
    setError(null);
    setSoft(false);
    setRemoved(false);
  };

  /** `asked`: the user already agreed to drop the work on the open picture. */
  const load = useCallback(async (file: File, asked = false) => {
    quiet();
    setPending(null);
    const n = ++chosen.current;
    try {
      const next = await read(file);
      if (n !== chosen.current) return;
      // a removal may have started while the file was being read
      if (!asked && (pictureRef.current?.session.dirty || running.current)) return setPending(file);
      stop();
      setPicture(next);
      bump();
    } catch (e) {
      if (n === chosen.current) setError(codeOf(e));
    }
  }, [stop]);

  const open = useCallback(
    (file: File) => {
      // a removal under way is work too: it is not thrown away without asking
      if (pictureRef.current?.session.dirty || running.current) setPending(file);
      else void load(file);
    },
    [load],
  );

  /** A change of the selection or the history; not while a removal runs. */
  const change = useCallback((fn: (s: EditSession) => void) => {
    const p = pictureRef.current;
    if (!p || running.current) return;
    quiet();
    fn(p.session);
    bump();
  }, []);

  /** A stroke that marks nothing (a tap with the lasso) changes nothing, so it must not cost the redo steps. */
  const addStroke = useCallback(
    (stroke: Stroke) =>
      change((s) => {
        if (stroke.tool === "erase" || selects(stroke, s.width, s.height)) s.addStroke(stroke);
      }),
    [change],
  );

  const remove = useCallback(async () => {
    const p = pictureRef.current;
    if (!p || running.current) return;
    const { session } = p;
    const { width, height } = session;
    setError(null);
    setRemoved(false);
    const mask = rasterise(session.strokes, width, height);
    let patches: Patch[];
    try {
      patches = planPatches(mask, width, height);
    } catch (e) {
      setError(codeOf(e));
      return;
    }
    if (!patches.length) return setError("inpaint_empty"); // everything was erased again
    if (!soft && patches.some((x) => x.side > WARN_SIDE)) {
      setSoft(true);
      return;
    }
    setSoft(false);
    const ctl = new AbortController();
    running.current = ctl;
    const stopped = () => ctl.signal.aborted || pictureRef.current !== p;
    try {
      setBusy({ phase: "waiting" }); // until the worker says something: it may be behind another job
      const warm = await prefetchModel(INPAINT_MODEL.id, {
        signal: ctl.signal,
        onProgress: (x) => {
          if (x.phase !== "download") return;
          fetching.current = !x.cached;
          setBusy({ phase: "download", loaded: x.loaded, total: x.total, cached: x.cached });
        },
      });
      if (stopped()) return;
      if (!warm.ok) throw new Error(warm.code);
      fetching.current = false;
      void requestPersistence(navigator.storage);
      const edits: PatchEdit[] = [];
      for (const [i, patch] of patches.entries()) {
        setBusy({ phase: "run", done: i + 1, count: patches.length });
        const before = cutPatch(session.rgba, width, height, patch);
        const selection = cutSelection(mask, width, height, patch);
        const r = await inpaintPatch(before, selection, patch.side, { signal: ctl.signal });
        if (stopped()) return;
        if (!r.ok) throw new Error(r.code);
        const edit = editFrom(session.rgba, width, height, patch, r.value.rgba);
        if (edit) edits.push(edit);
      }
      // all crops together: a removal is one step, and an error or a cancel changes nothing
      session.apply(edits);
      setRemoved(true);
      bump();
    } catch (e) {
      if (!stopped()) setError(codeOf(e));
    } finally {
      if (running.current === ctl) {
        running.current = null;
        fetching.current = false;
        setBusy(null);
      }
    }
  }, [soft]);

  const download = useCallback(async () => {
    const p = pictureRef.current;
    if (!p) return;
    const revision = p.session.revision; // Undo and Remove stay usable while the file is made
    const r = await encodePng(p.session.rgba, p.session.width, p.session.height);
    if (!r.ok) return setError(r.code);
    const dot = p.name.lastIndexOf(".");
    saveBlob(r.value, `${(dot > 0 ? p.name.slice(0, dot) : p.name) || "image"}.removed.png`);
    p.session.markSaved(revision);
    bump();
  }, []);

  useEffect(() => () => running.current?.abort(), []);

  return useMemo(
    () => ({ picture, rev, pending, busy, error, soft, removed, open, confirm: () => pending && void load(pending, true), dismiss: () => setPending(null), change, addStroke, remove, cancel: stop, download }),
    [picture, rev, pending, busy, error, soft, removed, open, load, change, addStroke, remove, stop, download],
  );
}

const Ctx = createContext<ReturnType<typeof useRemoveObjectState> | null>(null);

export function RemoveObjectProvider({ children }: { children: ReactNode }) {
  return <Ctx.Provider value={useRemoveObjectState()}>{children}</Ctx.Provider>;
}

export function useRemoveObject(): ReturnType<typeof useRemoveObjectState> {
  const v = useContext(Ctx);
  if (!v) throw new Error("RemoveObjectProvider is missing");
  return v;
}
