import { revokeAllSaved, saveBlob, switchTheme, useTheme, useToast } from "@workspaces/shared";
import { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { DropZone } from "./components/DropZone";
import { EmptyState } from "./components/EmptyState";
import { FileList } from "./components/FileList";
import { AiWorkbench } from "./components/AiWorkbench";
import { ModeBar } from "./components/ModeBar";
import { AiJobsProvider } from "./ai/AiJobsContext";
import { StickersProvider } from "./sticker/StickersContext";
import { StickerWorkbench } from "./components/StickerWorkbench";
import { RemoveObjectWorkbench } from "./components/RemoveObjectWorkbench";
import { RemoveObjectProvider } from "./inpaint/useRemoveObject";
import { rowsBusy } from "./theme/motion/layer";
import { MotionLayer } from "./theme/motion/MotionLayer";
import { isAiMode, type Mode } from "./mode";

// 3D Capture loads on demand: it must not weigh on the converter (see src/capture and docs).
const CaptureWorkbench = lazy(() => import("./capture/CaptureWorkbench"));
import { CompareSheet } from "./components/CompareSheet";
import { EditorSheet } from "./components/EditorSheet";
import { sha256Hex } from "./editor/hash";
import type { Recipe } from "./editor/recipe";
import { useRecipeStore } from "./editor/useRecipeStore";
import { DECODABLE } from "./thumb";
import { InspectorSheet } from "./components/InspectorSheet";
import { Header } from "./components/Header";
import { OptionsBar } from "./components/OptionsBar";
import { Privacy } from "./components/Privacy";
import { timeoutFor } from "./forge/timeouts";
import { dhashFile, stripFile } from "./meta/api";
import { duplicateOf } from "./meta/duplicates";
import { errorMessage, detectLang, makeT, saveLang, type Lang } from "./i18n";
import { Telemetry } from "./lib/telemetry";
import { canStreamZip, checkStreamable, pickZipHandle, zipFiles, zipToFile } from "./lib/zip";
import { KEEP } from "./formats";
import { DEFAULT_OPTIONS, type UiOptions } from "./options";
import { guessFormat, MAX_FILE_BYTES, rowsReducer, type Row } from "./state";
import { registerServiceWorker } from "@workspaces/shared/sw";
import { useBackground } from "./theme/useBackground";
import { warmPictures } from "./theme/warm";
import { ThemeContext } from "./theme/ThemeContext";
import { initialTheme, THEMES, type AppTheme } from "./theme/themes";
import { useRunner } from "./useRunner";
import type { ConvertResult } from "./forge/types";

const SMALL_BATCH = 5;

/** The scene to open when no current theme name is stored (an old name is mapped, the pre-paint script may not have been able to rewrite it). */
function startTheme(systemDark: boolean): AppTheme {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem("theme");
  } catch {
    /* blocked storage reads as nothing stored */
  }
  return initialTheme(stored, systemDark);
}

export default function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const [theme, setTheme] = useTheme("theme", THEMES, startTheme) as [AppTheme, (t: AppTheme) => void];
  const themeRef = useRef(theme);
  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);
  const latestSwitch = useRef(0);
  // what the theme switch shows: the choice at once, while the scene itself waits a moment for its pictures
  const [pending, setPending] = useState<AppTheme | null>(null);
  // The new scene is warmed (its pictures decoded, at most a moment), then the whole page changes behind a sweep. A
  // second choice made meanwhile wins: an older, slower one is dropped instead of landing last.
  const onTheme = useCallback(
    (next: AppTheme) => {
      const id = ++latestSwitch.current;
      setPending(next);
      void warmPictures(next).then(() => {
        if (id !== latestSwitch.current) return;
        const done = () => setPending(null);
        if (next === themeRef.current) return done();
        const change = () => flushSync(() => setTheme(next));
        try {
          void switchTheme(change).then(done, done);
        } catch {
          change(); // a browser that refuses the transition still changes the scene, just without the sweep
          done();
        }
      });
    },
    [setTheme],
  );
  const { change: onBackground } = useBackground(theme);
  const toast = useToast();
  const [options, setOptions] = useState<UiOptions>(DEFAULT_OPTIONS);
  const [editOptions, setEditOptions] = useState<UiOptions>({ ...DEFAULT_OPTIONS, target: KEEP });
  const [rows, dispatch] = useReducer(rowsReducer, []);
  const [live, setLive] = useState("");
  const [zipping, setZipping] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState<string | null>(null);
  const [comparing, setComparing] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("convert");
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [stripError, setStripError] = useState<string | null>(null);
  const [hashes, setHashes] = useState<ReadonlyMap<string, string>>(new Map());

  const t = useMemo(() => makeT(lang), [lang]);
  const tRef = useRef(t);
  tRef.current = t;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const editOptionsRef = useRef(editOptions);
  editOptionsRef.current = editOptions;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const telemetry = useRef<Telemetry | null>(null);
  const focusAfterRemove = useRef<string | null>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => registerServiceWorker(() => toast.show(tRef.current("pwa.updated")), import.meta.env.PROD), [toast]);

  useEffect(() => {
    const tel = new Telemetry();
    telemetry.current = tel;
    return () => {
      tel.dispose();
      telemetry.current = null;
      revokeAllSaved();
    };
  }, []);

  const onResult = useCallback((row: Row, result: ConvertResult, outName?: string) => {
    if (rowsRef.current.length > SMALL_BATCH) return;
    const tr = tRef.current;
    setLive(
      result.ok
        ? tr("live.done", { name: outName ?? row.file.name, target: row.target.toUpperCase() })
        : tr("live.error", { name: row.file.name, message: errorMessage(tr, result.code, { target: row.target, src: row.src, timeoutMs: timeoutFor({ target: row.target, quality: 0 }, row.file.size) }) }),
    );
  }, []);

  const { releaseName, converterDown } = useRunner({ rows, dispatch, options: optionsRef, editOptions: editOptionsRef, telemetry, onResult });

  // Summary announcement when a larger batch finishes.
  const pendingPrev = useRef(0);
  useEffect(() => {
    const pending = rows.filter((r) => r.status === "queued" || r.status === "working").length;
    if (pendingPrev.current > 0 && pending === 0 && rows.length > SMALL_BATCH) {
      const failed = rows.filter((r) => r.status === "error").length;
      setLive(t("live.allDone", { ok: rows.length - failed, failed }));
    }
    pendingPrev.current = pending;
  }, [rows, t]);

  // Move focus to a sensible place after a row is removed.
  useEffect(() => {
    const id = focusAfterRemove.current;
    if (id === null) return;
    focusAfterRemove.current = null;
    const target = id ? document.querySelector<HTMLElement>(`[data-remove="${CSS.escape(id)}"]`) : document.getElementById("drop-button");
    (target ?? document.getElementById("drop-button"))?.focus();
  }, [rows]);

  const targetRef = useRef(options.target);
  targetRef.current = options.target;
  const store = useRecipeStore(() => toast.show(tRef.current("toast.editsSession")));
  const storeRef = useRef(store);
  storeRef.current = store;
  const adding = useRef<Promise<void>>(Promise.resolve());
  const addFiles = useCallback((files: File[], origin?: "edit") => {
    // One drop at a time and one file hashed at a time: rows keep their order and only one file is read into
    // memory for hashing at once. Edits saved for the same picture (same bytes) come back with it, before its
    // first conversion; nothing is hashed when nothing is saved, or for pictures the editor cannot open.
    adding.current = adding.current.then(async () => {
      let recipes: (Recipe | null)[] | undefined;
      try {
        if (!(await storeRef.current.isEmpty())) {
          recipes = [];
          for (const f of files) {
            const src = guessFormat(f);
            recipes.push(f.size > MAX_FILE_BYTES || src === undefined || !DECODABLE.has(src) ? null : await storeRef.current.load(await sha256Hex(f)));
          }
        }
      } catch {
        recipes = undefined;
      }
      dispatch({ type: "add", files, target: origin === "edit" ? KEEP : targetRef.current, ...(origin ? { origin } : {}), recipes });
    });
  }, []);

  const onEditFiles = useCallback((files: File[]) => addFiles(files, "edit"), [addFiles]);
  const onOptions = useCallback((patch: Partial<UiOptions>) => setOptions((o) => ({ ...o, ...patch })), []);
  const onGlobalTarget = useCallback((target: string) => {
    setOptions((o) => ({ ...o, target }));
    dispatch({ type: "setTarget", id: "all", target, origin: "convert" });
  }, []);
  const onEditOptions = useCallback((patch: Partial<UiOptions>) => setEditOptions((o) => ({ ...o, ...patch })), []);
  const onEditTarget = useCallback((target: string) => {
    setEditOptions((o) => ({ ...o, target }));
    dispatch({ type: "setTarget", id: "all", target, origin: "edit" });
  }, []);
  const onRowTarget = useCallback((id: string, target: string) => dispatch({ type: "setTarget", id, target }), []);

  const onRemove = useCallback(
    (id: string) => {
      const list = rowsRef.current;
      const i = list.findIndex((r) => r.id === id);
      const row = list[i];
      focusAfterRemove.current = (list[i + 1] ?? list[i - 1])?.id ?? "";
      releaseName(id);
      dispatch({ type: "remove", id });
      if (row) setLive(tRef.current("live.removed", { name: row.file.name }));
    },
    [releaseName],
  );

  const onClear = useCallback(() => {
    const origin = modeRef.current === "edit" ? "edit" : "convert";
    // only the names of the cleared list are given back: the other list keeps its files and their names
    for (const r of rowsRef.current) if ((r.origin ?? "convert") === origin) releaseName(r.id);
    setZipError(null);
    focusAfterRemove.current = "";
    dispatch({ type: "clear", origin });
    setLive(tRef.current("live.cleared"));
  }, [releaseName]);

  const onDownload = useCallback((id: string) => {
    const row = rowsRef.current.find((r) => r.id === id);
    if (row?.result?.ok && row.outName) saveBlob(new Blob([row.result.bytes], { type: row.result.mime }), row.outName);
  }, []);

  const onZip = useCallback(async () => {
    const origin = modeRef.current === "edit" ? "edit" : "convert";
    const files = rowsRef.current.flatMap((r) =>
      (r.origin ?? "convert") === origin && r.status === "done" && r.result?.ok && r.outName ? [{ name: r.outName, bytes: new Uint8Array(r.result.bytes) }] : [],
    );
    if (files.length < 2) return;
    setZipping(true);
    setZipError(null);
    try {
      // The picker must open straight from the click, before anything is awaited. Where it does not exist
      // (Firefox, Safari) or fails for another reason than the user cancelling, the in-memory ZIP is used.
      let handle: Awaited<ReturnType<typeof pickZipHandle>> | null = null;
      if (canStreamZip()) {
        checkStreamable(files); // before the dialog: a refused archive must not leave an empty file on disk
        try {
          handle = await pickZipHandle();
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") return; // the user closed the dialog
        }
      }
      if (handle) await zipToFile(files, handle);
      else saveBlob(await zipFiles(files), "image-forge.zip");
      setLive(tRef.current("live.zipReady"));
    } catch (e) {
      setZipError(errorMessage(tRef.current, e instanceof Error && e.message === "zip_too_large" ? "zip_too_large" : "zip_failed"));
    } finally {
      setZipping(false);
    }
  }, []);

  const onLang = useCallback((l: Lang) => {
    setLang(l);
    saveLang(l);
  }, []);

  const onInspect = useCallback((id: string) => setInspecting(id), []);
  const onCompare = useCallback((id: string) => setComparing(id), []);
  const onEdit = useCallback((id: string) => setEditing(id), []);
  const onEdited = useCallback((id: string, recipe: Recipe) => dispatch({ type: "setRecipe", id, recipe }), []);
  const onClearEdits = useCallback(async () => {
    await storeRef.current.clearAll();
    toast.show(tRef.current("toast.editsCleared"));
  }, [toast]);

  const onStrip = useCallback(async (id: string) => {
    const row = rowsRef.current.find((r) => r.id === id);
    if (!row) return;
    const r = await stripFile(row.file, true);
    if (!r.ok) {
      setStripError(tRef.current("insp.failed"));
      setLive(tRef.current("insp.failed"));
      return;
    }
    setStripError(null);
    const ext = row.src === "jpeg" ? "jpg" : (row.src ?? "bin");
    const dot = row.file.name.lastIndexOf(".");
    const base = dot > 0 ? row.file.name.slice(0, dot) : row.file.name;
    saveBlob(new Blob([r.value], { type: row.file.type || "application/octet-stream" }), `${base}.clean.${ext}`);
  }, []);

  // Difference hashes for duplicate detection: each row is requested once (the set survives re-renders), results
  // are kept only for rows that still exist.
  const hashRequested = useRef(new Set<string>());
  useEffect(() => {
    for (const row of rows) {
      if (hashRequested.current.has(row.id) || row.src === "svg" || row.src === undefined) continue;
      hashRequested.current.add(row.id);
      const { id, file } = row;
      void dhashFile(file).then((r) => {
        if (r.ok && rowsRef.current.some((x) => x.id === id)) setHashes((m) => new Map(m).set(id, r.value));
      });
    }
    setHashes((m) => {
      const live = new Set(rows.map((r) => r.id));
      if ([...m.keys()].every((k) => live.has(k))) return m;
      return new Map([...m].filter(([k]) => live.has(k)));
    });
  }, [rows]);

  // Convert and Edit are separate lists: what is shown, zipped and compared for duplicates belongs to one of them
  const inEditMode = mode === "edit";
  const viewRows = useMemo(() => rows.filter((r) => (r.origin === "edit") === inEditMode), [rows, inEditMode]);
  const duplicates = useMemo(() => {
    const order = viewRows.map((r) => r.id);
    const names = new Map(viewRows.map((r) => [r.id, r.file.name]));
    const out: Record<string, string> = {};
    for (const id of order) {
      const other = duplicateOf(order, hashes, id);
      if (other) out[id] = names.get(other) ?? "";
    }
    return out;
  }, [viewRows, hashes]);

  const hasSvg = rows.some((r) => r.origin !== "edit" && r.src === "svg");

  return (
    <ThemeContext.Provider value={theme}>
    <div className="app">
      <Header t={t} lang={lang} theme={pending ?? theme} onLang={onLang} onTheme={onTheme} onBackground={onBackground} />
      <AiJobsProvider>
      <StickersProvider>
      <RemoveObjectProvider>
      <MotionLayer theme={theme} convertBusy={rowsBusy(rows)} />
      <main id="main">
        <ModeBar t={t} mode={mode} onChange={setMode} />
        <div className="main" role="tabpanel" id="mode-panel" aria-labelledby={`tab-${mode}`}>
          {stripError && (
            <p className="alert" role="alert">
              {stripError}
            </p>
          )}
          {converterDown && (
            <p className="alert" role="alert">
              {t("fatal.noWasm")}
            </p>
          )}
          {mode === "capture" ? (
            <Suspense fallback={null}>
              <CaptureWorkbench t={t} />
            </Suspense>
          ) : mode === "removeObject" ? (
            <RemoveObjectWorkbench t={t} />
          ) : mode === "sticker" ? (
            <StickerWorkbench t={t} />
          ) : isAiMode(mode) ? (
            <AiWorkbench t={t} kind={mode} />
          ) : (
            <>
              <div className="side">
                <DropZone t={t} onFiles={inEditMode ? onEditFiles : addFiles} />
                <Privacy t={t} />
                {inEditMode ? (
                  <OptionsBar t={t} variant="edit" value={editOptions} showSvg={false} onChange={onEditOptions} onTarget={onEditTarget} onClearEdits={() => void onClearEdits()} />
                ) : (
                  <OptionsBar t={t} value={options} showSvg={hasSvg} onChange={onOptions} onTarget={onGlobalTarget} onClearEdits={() => void onClearEdits()} />
                )}
              </div>
              <div className="results">
                {viewRows.length === 0 ? (
                  <EmptyState t={t} variant={inEditMode ? "edit" : "convert"} />
                ) : (
                  <FileList
                    t={t}
                    rows={viewRows}
                    zipping={zipping}
                    zipError={zipError}
                    onTarget={onRowTarget}
                    onRemove={onRemove}
                    onDownload={onDownload}
                    onInspect={onInspect}
                    onStrip={onStrip}
                    onCompare={onCompare}
                    onEdit={onEdit}
                    emphasizeEdit={inEditMode}
                    duplicates={duplicates}
                    onZip={onZip}
                    onClear={onClear}
                  />
                )}
              </div>
            </>
          )}
        </div>
      </main>
      </RemoveObjectProvider>
      </StickersProvider>
      </AiJobsProvider>
      <EditorSheet t={t} row={rows.find((r) => r.id === editing) ?? null} store={store} onClose={() => setEditing(null)} onDone={onEdited} />
      <CompareSheet t={t} row={rows.find((r) => r.id === comparing) ?? null} onClose={() => setComparing(null)} />
      <InspectorSheet t={t} row={rows.find((r) => r.id === inspecting) ?? null} onClose={() => setInspecting(null)} onStrip={onStrip} />
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {live}
      </div>
    </div>
    </ThemeContext.Provider>
  );
}
