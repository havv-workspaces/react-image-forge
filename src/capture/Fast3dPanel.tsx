import { saveBlob } from "@workspaces/shared";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { Key, Translate } from "../i18n";
import { gridSizeFor, type DeviceVerdict } from "./capability";
import type { Stage } from "./fast3d";
import { errorKey, overallProgress, STAGE_ORDER } from "./progress";
import type { PhotoItem } from "./usePhotos";
import { browserRepo, storageSupported } from "./storage/browser";
import { memoryBlobs } from "./storage/memory";
import { opfsBlobs } from "./storage/opfs";
import { DEFAULT_LOOK, type Look } from "./export/look";
import { useFast3d } from "./useFast3d";

// three.js and react-three-fiber live in their own chunk: they load only when a model has been built.
const ModelStudio = lazy(() => import("./export/ModelStudio"));

const MAX_SPLAT_FILE = 400 * 1024 * 1024;
const baseName = (name: string) => name.replace(/\.[^./\\]+$/, "") || "model";

/** Make a 3D model from the chosen photo, watch it being made, and save the .glb. */
export function Fast3dPanel({ t, photo, verdict }: { t: Translate; photo: PhotoItem | null; verdict: DeviceVerdict | null }) {
  const { state, start, cancel, reset } = useFast3d();
  const [opened, setOpened] = useState<{ glb: Uint8Array; name: string } | null>(null);
  const [splat, setSplat] = useState<{ ply: Uint8Array; name: string } | null>(null);
  const [splatWork, setSplatWork] = useState<"idle" | "cleaning" | "failed" | { from: number; to: number }>("idle");
  const [save, setSave] = useState<{ status: "idle" | "saving" | "saved" | "quota" | "failed" | "off"; id?: string }>({ status: "idle" });
  const savedGlb = useRef<Uint8Array | null>(null);
  // a finished model is saved to the projects by itself, once
  useEffect(() => {
    if (state.status !== "done") {
      savedGlb.current = null;
      setSave({ status: "idle" });
      return;
    }
    if (savedGlb.current === state.glb) return;
    savedGlb.current = state.glb;
    const repo = browserRepo();
    if (!repo) return setSave({ status: "off" });
    setSave({ status: "saving" });
    const f = photo?.file;
    void repo
      .saveRun({ name: baseName(photo?.name ?? "model"), photo: f ? { type: f.type, bytes: f } : undefined, glb: state.glb, vertices: state.stats.vertices, faces: state.stats.faces, look: DEFAULT_LOOK })
      .then((id) => setSave({ status: "saved", id }), (e: unknown) => setSave({ status: e instanceof Error && e.message === "quota" ? "quota" : "failed" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  const rememberLook = (look: Look) => {
    if (save.id) void browserRepo()?.saveLook(save.id, look);
  };
  const canRun = photo !== null && verdict !== null && verdict.fast !== "blocked";

  function stageText(): { text: string; value: number | undefined } {
    if (state.status !== "running") return { text: "", value: 0 };
    const { stage, fraction, cached } = state;
    if (stage === "waiting") return { text: t("capture.stage.waiting"), value: undefined };
    if (stage === "download") return { text: cached ? t("capture.stage.cached") : t("capture.stage.download", { pct: Math.round(fraction * 100) }), value: fraction };
    const i = STAGE_ORDER.indexOf(stage as Stage) + 1;
    return { text: `${t("capture.step", { i, n: STAGE_ORDER.length })}: ${t(`capture.stage.${stage}` as Key)}`, value: overallProgress(stage as Stage, fraction) };
  }

  return (
    <section className="capture__make" aria-labelledby="capture-make" data-status={state.status} data-vertices={state.status === "done" ? state.stats.vertices : undefined} data-faces={state.status === "done" ? state.stats.faces : undefined} data-timings={state.status === "done" ? JSON.stringify(state.stats.timingsMs) : undefined} data-gpu={state.status === "done" && state.gpu ? JSON.stringify(state.gpu) : undefined}>
      <h3 id="capture-make">{t("capture.make")}</h3>
      <p className="capture__muted">{t("capture.fastNote")}</p>

      {(state.status === "idle" || state.status === "failed") && (
        <>
          {photo === null && <p>{t("capture.needPhoto")}</p>}
          {state.status === "failed" && (
            <p className="capture__problem" role="alert">
              {t(errorKey(state.code))}
            </p>
          )}
          <p>
            <button type="button" className="capture__button" disabled={!canRun} onClick={() => photo && verdict && void start(photo.file, gridSizeFor(verdict))}>
              {t("capture.make")}
            </button>
          </p>
        </>
      )}

      {state.status !== "running" && state.status !== "done" && (
        <p>
          <label className="capture__button capture__button--quiet capture__open">
            {t("capture.openGlb")}
            <input
              type="file"
              accept=".glb,model/gltf-binary"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f && f.size <= 50 * 1024 * 1024) setOpened({ glb: new Uint8Array(await f.arrayBuffer()), name: baseName(f.name) });
              }}
            />
          </label>
        </p>
      )}
      {state.status !== "running" && state.status !== "done" && (
        <p>
          <label className="capture__button capture__button--quiet capture__open">
            {t("capture.openSplat")}
            <input
              type="file"
              accept=".ply"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f || f.size > MAX_SPLAT_FILE) return;
                const ply = new Uint8Array(await f.arrayBuffer());
                setSplatWork("idle");
                setSplat({ ply, name: baseName(f.name) });
              }}
            />
          </label>
        </p>
      )}
      {splat && state.status !== "done" && (
        <>
          <p>
            <button
              type="button"
              className="capture__button capture__button--quiet"
              disabled={splatWork === "cleaning"}
              onClick={async () => {
                setSplatWork("cleaning");
                try {
                  const [{ cleanSplatFile }, { readSplatPly }] = await Promise.all([import("./jobs/runSplatCleanup"), import("./splat/ply")]);
                  const before = readSplatPly(splat.ply).count;
                  const out = await cleanSplatFile(splat.ply, storageSupported() ? opfsBlobs() : memoryBlobs());
                  setSplat({ ...splat, ply: out });
                  setSplatWork({ from: before, to: readSplatPly(out).count });
                } catch {
                  setSplatWork("failed");
                }
              }}
            >
              {t(splatWork === "cleaning" ? "capture.splat.cleaning" : "capture.splat.clean")}
            </button>
          </p>
          {typeof splatWork === "object" && (
            <p role="status" className="capture__verdict capture__verdict--ready">
              {t("capture.splat.cleaned", { from: splatWork.from, to: splatWork.to })}
            </p>
          )}
          {splatWork === "failed" && (
            <p className="capture__problem" role="alert">
              {t("capture.splat.err")}
            </p>
          )}
          <Suspense fallback={<p role="status">{t("capture.checking")}</p>}>
            <ModelStudio key={`${splat.name}-${splat.ply.byteLength}`} t={t} splat={splat.ply} baseName={splat.name} busy={state.status === "running"} />
          </Suspense>
        </>
      )}
      {opened && state.status !== "done" && (
        <Suspense fallback={<p role="status">{t("capture.checking")}</p>}>
          <ModelStudio key={opened.name} t={t} glb={opened.glb} baseName={opened.name} busy={state.status === "running"} />
        </Suspense>
      )}

      {state.status === "running" && (
        <>
          <p role="status">{stageText().text}</p>
          <progress className="capture__bar" max={1} value={stageText().value} aria-label={t("capture.make")} />
          <p>
            <button type="button" className="capture__button capture__button--quiet" onClick={cancel}>
              {t("capture.cancel")}
            </button>
          </p>
        </>
      )}

      {state.status === "done" && (
        <>
          <p role="status" className="capture__verdict capture__verdict--ready">
            {t("capture.done")}
          </p>
          {state.stats.parts > 1 && (
            <p className="capture__problem" role="note">
              {t("capture.multi", { n: state.stats.parts })}
            </p>
          )}
          {(save.status === "saved" || save.status === "quota" || save.status === "failed") && (
            <p role={save.status === "saved" ? "status" : "alert"} className={save.status === "saved" ? "capture__muted" : "capture__problem"} data-save={save.status}>
              {t(save.status === "saved" ? "capture.saved" : save.status === "quota" ? "capture.saveFailed.quota" : "capture.saveFailed")}
            </p>
          )}
          <p className="capture__muted">{t("capture.stats", { v: state.stats.vertices, f: state.stats.faces, g: state.stats.gridSize, s: state.seconds.toFixed(1) })}</p>
          <figure className="capture__shown">
            <img src={state.previewUrl} alt="" width={160} height={160} />
            <figcaption className="capture__muted">{t("capture.shown")}</figcaption>
          </figure>
          <Suspense fallback={<p role="status">{t("capture.checking")}</p>}>
            <ModelStudio t={t} glb={state.glb} baseName={baseName(photo?.name ?? "model")} onLookChange={rememberLook} />
          </Suspense>
          <p>
            <button type="button" className="capture__button" onClick={() => saveBlob(new Blob([state.glb as BlobPart], { type: "model/gltf-binary" }), `${baseName(photo?.name ?? "model")}.glb`)}>
              {t("capture.download")}
            </button>{" "}
            <button type="button" className="capture__button capture__button--quiet" onClick={reset}>
              {t("capture.again")}
            </button>
          </p>
        </>
      )}
    </section>
  );
}
