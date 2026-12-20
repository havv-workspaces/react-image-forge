import { saveBlob } from "@workspaces/shared";
import { useState } from "react";
import type { Key, Translate } from "../../i18n";
import { zipFiles } from "../../lib/zip";
import { useVideoFrames } from "./useVideoFrames";

const baseName = (name: string) => name.replace(/\.[^./\\]+$/, "") || "video";

/** A video of a walk around the object, turned into the frames the high-quality mode needs. */
export function VideoPanel({ t }: { t: Translate }) {
  const { state, start, cancel } = useVideoFrames();
  const [zipping, setZipping] = useState(false);

  async function download() {
    if (state.status !== "done") return;
    setZipping(true);
    try {
      const files = await Promise.all(state.result.frames.map(async (f) => ({ name: `frame-${String(f.index + 1).padStart(3, "0")}.jpg`, bytes: new Uint8Array(await f.jpeg.arrayBuffer()) })));
      saveBlob(await zipFiles(files), `${baseName(state.name)}-frames.zip`);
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
              {t("capture.video.download")}
            </button>
          </p>
        </>
      )}
    </section>
  );
}
