import { saveBlob } from "@workspaces/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Key, Translate } from "../../i18n";
import { zipExport } from "./exportZip";
import { glbToPly } from "./meshPly";
import { DEFAULT_LOOK, LIGHTINGS, type Look } from "./look";
import type { PresetId } from "./presets";
import Viewer, { type ViewerApi } from "./Viewer";

type ExportState = { status: "idle" } | { status: "working"; done: number; total: number } | { status: "done"; name: string } | { status: "failed"; code: string };

/** The 3D model on screen with light and background controls, and the export to PNG / ZIP. */
/** `initialLook` is where it starts (a saved project); `onLookChange` hears the new look shortly after each change. */
export default function ModelStudio({ t, glb, splat, splatUp, baseName, busy, initialLook, onLookChange }: { t: Translate; glb?: Uint8Array; splat?: Uint8Array; splatUp?: readonly number[]; baseName: string; busy?: boolean; initialLook?: Look; onLookChange?: (look: Look) => void }) {
  const [look, setLook] = useState<Look>(initialLook ?? DEFAULT_LOOK);
  const lastHeard = useRef<Look>(look);
  useEffect(() => {
    if (!onLookChange || look === lastHeard.current) return;
    const timer = setTimeout(() => {
      lastHeard.current = look;
      onLookChange(look);
    }, 400);
    return () => clearTimeout(timer);
  }, [look, onLookChange]);
  const [preset, setPreset] = useState<PresetId>("ecommerce-8");
  const [exp, setExp] = useState<ExportState>({ status: "idle" });
  const [viewError, setViewError] = useState<string | null>(null);
  const [ready, setReady] = useState(false); // the model is parsed: before that there is nothing to draw
  const [meshBusy, setMeshBusy] = useState(false); // a .ply or .usdz is being made: one at a time, and not beside a picture export
  const meshRunning = useRef(false);
  const apiRef = useRef<ViewerApi | null>(null);
  const abort = useRef<AbortController | null>(null);

  const run = useCallback(
    async (p: PresetId) => {
      const api = apiRef.current;
      if (!api) return;
      abort.current?.abort();
      const ac = new AbortController();
      abort.current = ac;
      setExp({ status: "working", done: 0, total: 1 });
      try {
        const frames = await api.render(p, { view: p === "square-2000", signal: ac.signal, onProgress: (done, total) => setExp({ status: "working", done, total }) });
        const name = p === "square-2000" ? `${baseName}.png` : `${baseName}-${p}.zip`;
        const blob = p === "square-2000" ? new Blob([frames[0]!.bytes as BlobPart], { type: "image/png" }) : await zipExport(frames);
        saveBlob(blob, name);
        setExp({ status: "done", name });
      } catch (e) {
        if (ac.signal.aborted) return setExp({ status: "idle" });
        const code = e instanceof Error && /^[a-z_]+$/.test(e.message) ? e.message : "export_failed";
        setExp({ status: "failed", code });
      }
    },
    [baseName],
  );

  /** The mesh as a .ply or .usdz file (the .glb itself is saved by the panels that hold it). */
  const saveMeshFile = useCallback(
    async (bytes: Uint8Array, kind: "ply" | "usdz") => {
      if (meshRunning.current) return;
      meshRunning.current = true;
      setMeshBusy(true);
      try {
        await new Promise<void>((r) => setTimeout(r, 0)); // let the busy state paint before the work, which holds the page
        const name = `${baseName}.${kind}`;
        const made = kind === "ply" ? await glbToPly(bytes) : await (await import("./meshUsdz")).glbToUsdz(bytes);
        saveBlob(new Blob([made as BlobPart], { type: kind === "usdz" ? "model/vnd.usdz+zip" : "application/octet-stream" }), name);
        setExp({ status: "done", name });
      } catch (e) {
        const code = e instanceof Error && /^[a-z_]+$/.test(e.message) ? e.message : "export_failed";
        setExp({ status: "failed", code: code === "bad_glb" || code === "too_large" || code === "empty_mesh" ? "ply_failed" : code });
      } finally {
        meshRunning.current = false;
        setMeshBusy(false);
      }
    },
    [baseName],
  );

  const bgValue = look.background.kind === "color" ? "color" : look.background.kind;
  const working = exp.status === "working";
  const cannotExport = working || meshBusy || !ready;
  return (
    <section className="capture__studio" aria-labelledby="capture-studio" data-export={exp.status}>
      <h3 id="capture-studio">{t("capture.studio")}</h3>
      {viewError ? (
        <p className="capture__problem" role="alert">
          {t(viewError === "context_lost" ? "capture.view.lost" : "capture.view.failed")}
        </p>
      ) : (
        <Viewer glb={glb} splat={splat} splatUp={splatUp} look={look} preset={preset} busy={busy} apiRef={apiRef} onError={setViewError} onReady={setReady} />
      )}
      <p className="capture__muted">{t("capture.view.hint")}</p>
      {splat && <p className="capture__muted">{t("capture.splat.note")}</p>}

      <div className="capture__controls">
        {!splat && (
        <label>
          {t("capture.light")}
          <select value={look.lighting} onChange={(e) => setLook({ ...look, lighting: e.target.value as Look["lighting"] })}>
            {LIGHTINGS.map((l) => (
              <option key={l} value={l}>
                {t(`capture.light.${l}` as Key)}
              </option>
            ))}
          </select>
        </label>
        )}
        <label>
          {t("capture.bg")}
          <select
            value={bgValue}
            onChange={(e) => {
              const v = e.target.value;
              setLook({ ...look, background: v === "color" ? { kind: "color", hex: look.background.kind === "color" ? look.background.hex : "#ffffff" } : v === "transparent" ? { kind: "transparent" } : { kind: "preset" } });
            }}
          >
            <option value="preset">{t("capture.bg.preset")}</option>
            <option value="transparent">{t("capture.bg.transparent")}</option>
            <option value="color">{t("capture.bg.color")}</option>
          </select>
        </label>
        {look.background.kind === "color" && <input type="color" aria-label={t("capture.bg.color")} value={look.background.hex} onChange={(e) => setLook({ ...look, background: { kind: "color", hex: e.target.value } })} />}
        <label className="capture__check">
          <input type="checkbox" checked={look.groundShadow ?? preset === "ecommerce-8"} onChange={(e) => setLook({ ...look, groundShadow: e.target.checked })} />
          {t("capture.shadow")}
        </label>
      </div>

      <div className="capture__controls">
        <button
          type="button"
          className="capture__button"
          disabled={cannotExport}
          onClick={() => {
            setPreset("ecommerce-8");
            void run("ecommerce-8");
          }}
        >
          {t("capture.export.ecommerce")}
        </button>
        <button
          type="button"
          className="capture__button capture__button--quiet"
          disabled={cannotExport}
          onClick={() => {
            setPreset("square-2000");
            void run("square-2000");
          }}
        >
          {t("capture.export.square")}
        </button>
        {glb && (
          <button type="button" className="capture__button capture__button--quiet" disabled={cannotExport} onClick={() => void saveMeshFile(glb, "ply")}>
            {t("capture.downloadPly")}
          </button>
        )}
        {glb && (
          <button type="button" className="capture__button capture__button--quiet" disabled={cannotExport} onClick={() => void saveMeshFile(glb, "usdz")}>
            {t("capture.downloadUsdz")}
          </button>
        )}
        {working && (
          <button type="button" className="capture__button capture__button--quiet" onClick={() => abort.current?.abort()}>
            {t("capture.cancel")}
          </button>
        )}
      </div>
      {exp.status === "working" && (
        <p role="status">
          <progress className="capture__bar" max={exp.total} value={exp.done} /> {t("capture.export.working", { i: Math.min(exp.done + 1, exp.total), n: exp.total })}
        </p>
      )}
      {exp.status === "done" && (
        <p role="status" className="capture__verdict capture__verdict--ready">
          {t("capture.export.done", { name: exp.name })}
        </p>
      )}
      {exp.status === "failed" && (
        <p className="capture__problem" role="alert">
          {t(exp.code === "size_too_large" ? "capture.export.err.size" : exp.code === "ply_failed" ? "capture.export.err.ply" : "capture.export.err.failed")}
        </p>
      )}
    </section>
  );
}
