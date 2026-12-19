import { saveBlob } from "@workspaces/shared";
import { lazy, Suspense, useState } from "react";
import type { Key, Translate } from "../i18n";
import { gridSizeFor, type DeviceVerdict } from "./capability";
import type { Stage } from "./fast3d";
import { errorKey, overallProgress, STAGE_ORDER } from "./progress";
import type { PhotoItem } from "./usePhotos";
import { useFast3d } from "./useFast3d";

// three.js and react-three-fiber live in their own chunk: they load only when a model has been built.
const ModelStudio = lazy(() => import("./export/ModelStudio"));

const baseName = (name: string) => name.replace(/\.[^./\\]+$/, "") || "model";

/** Make a 3D model from the chosen photo, watch it being made, and save the .glb. */
export function Fast3dPanel({ t, photo, verdict }: { t: Translate; photo: PhotoItem | null; verdict: DeviceVerdict | null }) {
  const { state, start, cancel, reset } = useFast3d();
  const [opened, setOpened] = useState<{ glb: Uint8Array; name: string } | null>(null);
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
          <p className="capture__muted">{t("capture.stats", { v: state.stats.vertices, f: state.stats.faces, g: state.stats.gridSize, s: state.seconds.toFixed(1) })}</p>
          <figure className="capture__shown">
            <img src={state.previewUrl} alt="" width={160} height={160} />
            <figcaption className="capture__muted">{t("capture.shown")}</figcaption>
          </figure>
          <Suspense fallback={<p role="status">{t("capture.checking")}</p>}>
            <ModelStudio t={t} glb={state.glb} baseName={baseName(photo?.name ?? "model")} />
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
