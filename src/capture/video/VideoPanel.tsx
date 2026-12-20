import { saveBlob } from "@workspaces/shared";
import { useState } from "react";
import type { Key, Translate } from "../../i18n";
import { errorKey } from "../progress";
import { zipFiles } from "../../lib/zip";
import type { ExtractedFrame } from "./extract";
import { VIDEO_LIMITS } from "./frames";
import { useFrameMasks } from "./useFrameMasks";
import { useVideoFrames } from "./useVideoFrames";

const baseName = (name: string) => name.replace(/\.[^./\\]+$/, "") || "video";

/** A video of a walk around the object, turned into the frames the high-quality mode needs. */
export function VideoPanel({ t }: { t: Translate }) {
  const { state, start, cancel } = useVideoFrames();
  const masks = useFrameMasks();
  const [zipping, setZipping] = useState(false);

  async function download() {
    if (state.status !== "done") return;
    setZipping(true);
    try {
      const nameOf = (index: number) => `frame-${String(index + 1).padStart(3, "0")}`;
      const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
      // with masks: only the frames that have one, each with its mask in masks/ (the frame itself is never cut out)
      const files = masks.state.status === "done"
        ? (await Promise.all(masks.state.kept.map(async (k) => [{ name: `${nameOf(k.frame.index)}.jpg`, bytes: await bytes(k.frame.jpeg) }, { name: `masks/${nameOf(k.frame.index)}.png`, bytes: await bytes(k.mask) }]))).flat()
        : await Promise.all(state.result.frames.map(async (f) => ({ name: `${nameOf(f.index)}.jpg`, bytes: await bytes(f.jpeg) })));
      saveBlob(await zipFiles(files), `${baseName(state.name)}-${masks.state.status === "done" ? "masked" : "frames"}.zip`);
    } finally {
      setZipping(false);
    }
  }

  return (
    <section className="capture__video" aria-labelledby="capture-video" data-status={state.status} data-frames={state.status === "done" ? state.result.frames.length : undefined}>
      <h3 id="capture-video">{t("capture.video")}</h3>
      <p className="capture__muted">{t("capture.video.hint")}</p>

      {state.status !== "running" && (
        <p>
          <label className="capture__button capture__button--quiet capture__open">
            {state.status === "done" ? t("capture.video.another") : t("capture.video.choose")}
            <input
              type="file"
              accept="video/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                masks.cancel();
                if (f) void start(f);
              }}
            />
          </label>
        </p>
      )}

      {state.status === "failed" && (
        <p className="capture__problem" role="alert">
          {t(`capture.video.err.${state.code.replace("video_", "")}` as Key)}
        </p>
      )}

      {state.status === "running" && (
        <>
          <p role="status">{t("capture.video.working", { i: Math.min(state.done + 1, state.total), n: state.total })}</p>
          <progress className="capture__bar" max={state.total} value={state.done} aria-label={t("capture.video")} />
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
            {t("capture.video.done", { n: state.result.frames.length, s: Math.round(state.result.durationSec), blur: state.result.droppedBlur, dup: state.result.droppedDuplicate })}
          </p>
          {state.result.warnings.map((w) => (
            <p key={w} role="note" className="capture__problem">
              {t(w === "short_video" ? "capture.video.warn.short" : "capture.video.warn.few", { s: Math.round(state.result.durationSec), n: state.result.frames.length, blur: state.result.droppedBlur, dup: state.result.droppedDuplicate })}
            </p>
          ))}
          <div className="capture__frames">
            {state.previews.map((u) => (
              <img key={u} src={u} alt="" width={72} height={72} />
            ))}
          </div>
          <p>
            <button type="button" className="capture__button" disabled={zipping || state.result.frames.length === 0} onClick={() => void download()}>
              {t(masks.state.status === "done" ? "capture.masks.download" : "capture.video.download")}
            </button>
          </p>
          <MasksBlock t={t} frames={state.result.frames} masks={masks} />
        </>
      )}
    </section>
  );
}

function MasksBlock({ t, frames, masks }: { t: Translate; frames: ExtractedFrame[]; masks: ReturnType<typeof useFrameMasks> }) {
  const { state, start, cancel } = masks;
  const count = (v: string) => (state.status === "done" ? state.selection.dropped.filter((d) => d.verdict === v).length : 0);
  return (
    <div className="capture__masks" data-status={state.status} data-kept={state.status === "done" ? state.kept.length : undefined} data-ms={state.status === "done" ? state.ms : undefined}>
      <p className="capture__muted">{t("capture.masks.hint")}</p>
      {state.status !== "running" && (
        <p>
          <button type="button" className="capture__button" disabled={frames.length === 0} onClick={() => void start(frames)}>
            {t("capture.masks.run")}
          </button>
        </p>
      )}
      {state.status === "running" && (
        <>
          <p role="status">
            {state.progress.stage === "waiting"
              ? t("capture.stage.waiting")
              : state.progress.stage === "download"
                ? state.progress.cached
                  ? t("capture.stage.cached")
                  : t("capture.stage.download", { pct: Math.round(state.progress.fraction * 100) })
                : t("capture.masks.working", { i: Math.min(frames.length, Math.floor(state.progress.fraction * frames.length) + 1), n: frames.length })}
          </p>
          <progress className="capture__bar" max={1} value={state.progress.stage === "masks" ? state.progress.fraction : undefined} aria-label={t("capture.masks.run")} />
          <p>
            <button type="button" className="capture__button capture__button--quiet" onClick={cancel}>
              {t("capture.cancel")}
            </button>
          </p>
        </>
      )}
      {state.status === "failed" && (
        <p className="capture__problem" role="alert">
          {t(errorKey(state.code))}
        </p>
      )}
      {state.status === "done" && (
        <>
          <p role="status" className="capture__verdict capture__verdict--ready">
            {t("capture.masks.done", { n: state.kept.length, empty: count("empty"), small: count("small"), edge: count("edge"), s: Math.round(state.ms / 1000) })}
          </p>
          {state.kept.length < VIDEO_LIMITS.minUsableFrames && (
            <p role="note" className="capture__problem">
              {t("capture.masks.few", { n: state.kept.length })}
            </p>
          )}
        </>
      )}
    </div>
  );
}
