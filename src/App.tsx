import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { DropZone } from "./components/DropZone";
import { EmptyState } from "./components/EmptyState";
import { FileList } from "./components/FileList";
import { Header } from "./components/Header";
import { OptionsBar } from "./components/OptionsBar";
import { Privacy } from "./components/Privacy";
import { timeoutFor } from "./forge/timeouts";
import { errorMessage, detectLang, makeT, saveLang, type Lang } from "./i18n";
import { saveBlob, revokeAll } from "./lib/download";
import { Telemetry } from "./lib/telemetry";
import { zipFiles } from "./lib/zip";
import { DEFAULT_OPTIONS, type UiOptions } from "./options";
import { rowsReducer, type Row } from "./state";
import { applyTheme, detectTheme, type Theme } from "./theme";
import { useRunner } from "./useRunner";
import type { ConvertResult } from "./forge/types";

const SMALL_BATCH = 5;

export default function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const [theme, setTheme] = useState<Theme>(detectTheme);
  const [options, setOptions] = useState<UiOptions>(DEFAULT_OPTIONS);
  const [rows, dispatch] = useReducer(rowsReducer, []);
  const [live, setLive] = useState("");
  const [zipping, setZipping] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);

  const t = useMemo(() => makeT(lang), [lang]);
  const tRef = useRef(t);
  tRef.current = t;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const telemetry = useRef<Telemetry | null>(null);
  const focusAfterRemove = useRef<string | null>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const tel = new Telemetry();
    telemetry.current = tel;
    return () => {
      tel.dispose();
      telemetry.current = null;
      revokeAll();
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

  const { releaseName, resetNames, converterDown } = useRunner({ rows, dispatch, options: optionsRef, telemetry, onResult });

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
  const addFiles = useCallback((files: File[]) => dispatch({ type: "add", files, target: targetRef.current }), []);

  const onOptions = useCallback((patch: Partial<UiOptions>) => setOptions((o) => ({ ...o, ...patch })), []);
  const onGlobalTarget = useCallback((target: string) => {
    setOptions((o) => ({ ...o, target }));
    dispatch({ type: "setTarget", id: "all", target });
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
    resetNames();
    setZipError(null);
    focusAfterRemove.current = "";
    dispatch({ type: "clear" });
    setLive(tRef.current("live.cleared"));
  }, [resetNames]);

  const onDownload = useCallback((id: string) => {
    const row = rowsRef.current.find((r) => r.id === id);
    if (row?.result?.ok && row.outName) saveBlob(new Blob([row.result.bytes], { type: row.result.mime }), row.outName);
  }, []);

  const onZip = useCallback(async () => {
    const files = rowsRef.current.flatMap((r) =>
      r.status === "done" && r.result?.ok && r.outName ? [{ name: r.outName, bytes: new Uint8Array(r.result.bytes) }] : [],
    );
    if (files.length < 2) return;
    setZipping(true);
    setZipError(null);
    try {
      saveBlob(await zipFiles(files), "image-forge.zip");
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
  const onTheme = useCallback(() => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyTheme(next, true);
  }, [theme]);

  const hasSvg = rows.some((r) => r.src === "svg");

  return (
    <div className="app">
      <Header t={t} lang={lang} theme={theme} onLang={onLang} onTheme={onTheme} />
      <main className="main" id="main">
        {converterDown && (
          <p className="alert" role="alert">
            {t("fatal.noWasm")}
          </p>
        )}
        <div className="side">
          <DropZone t={t} onFiles={addFiles} />
          <Privacy t={t} />
          <OptionsBar t={t} value={options} showSvg={hasSvg} onChange={onOptions} onTarget={onGlobalTarget} />
        </div>
        <div className="results">
          {rows.length === 0 ? (
            <EmptyState t={t} />
          ) : (
            <FileList
              t={t}
              rows={rows}
              zipping={zipping}
              zipError={zipError}
              onTarget={onRowTarget}
              onRemove={onRemove}
              onDownload={onDownload}
              onZip={onZip}
              onClear={onClear}
            />
          )}
        </div>
      </main>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {live}
      </div>
    </div>
  );
}
