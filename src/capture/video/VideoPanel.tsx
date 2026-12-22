import { saveBlob } from "@workspaces/shared";
import { lazy, Suspense, useEffect, useState } from "react";
import type { Key, Translate } from "../../i18n";
import type { DeviceFacts } from "../capability";
import { errorKey } from "../progress";
import { assessHq, type HqReason } from "../splat/hqDevice";
import { zipFiles } from "../../lib/zip";
import { storageSupported } from "../storage/browser";
import { memoryBlobs } from "../storage/memory";
import { opfsBlobs } from "../storage/opfs";
import type { ExtractedFrame } from "./extract";
import { VIDEO_LIMITS } from "./frames";
import type { TrainPreset } from "../splat/trainPlan";
import type { OrbitCoverage } from "../splat/orbitCoverage";
import { useHqBuild, type SavedBuild } from "../splat/useHqBuild";
import { useFrameMasks, type MaskedFrame } from "./useFrameMasks";
import { useVideoFrames } from "./useVideoFrames";

const ModelStudio = lazy(() => import("../export/ModelStudio"));

const baseName = (name: string) => name.replace(/\.[^./\\]+$/, "") || "video";

/** A video of a walk around the object, turned into the frames the high-quality mode needs. */
export function VideoPanel({ t, facts }: { t: Translate; facts?: DeviceFacts | null }) {
  const { state, start, cancel } = useVideoFrames();
  const masks = useFrameMasks();
  const hq = useHqBuild();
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
      <HqBlock t={t} hq={hq} facts={facts} kept={masks.state.status === "done" && masks.state.kept.length >= 8 ? masks.state.kept : undefined} name={state.status === "done" ? baseName(state.name) : "capture"} />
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

/** Tells the user when the video went round only part of the object: the splat is only right from the sides that were filmed. */
function CoverageNote({ t, coverage }: { t: Translate; coverage: OrbitCoverage }) {
  if (coverage.verdict === "full") return null;
  return (
    <p role="note" className="capture__problem" data-coverage={coverage.verdict}>
      {t(coverage.verdict === "narrow" ? "capture.hq.coverage.narrow" : "capture.hq.coverage.partial", { arc: Math.round(coverage.arcDeg) })}
    </p>
  );
}

const STEPS = 3;

const HQ_REASONS: Record<HqReason, Key> = {
  no_webgpu: "capture.reason.no_webgpu",
  mobile: "capture.reason.mobile",
  small_buffer: "capture.hq.reason.small_buffer",
  low_storage: "capture.hq.reason.low_storage",
  not_isolated: "capture.reason.not_isolated",
};

function HqBlock({ t, hq, facts, kept, name }: { t: Translate; hq: ReturnType<typeof useHqBuild>; facts?: DeviceFacts | null; kept?: readonly MaskedFrame[]; name: string }) {
  const { state, start, cancel } = hq;
  const [preset, setPreset] = useState<TrainPreset>("draft");
  const running = state.status === "running" ? state : null;
  // what this device can do and how long it will take, before the build starts (unknown until the device facts are read)
  const verdict = kept && facts ? assessHq(facts, kept.length, preset) : null;
  const sec = verdict?.estimateSeconds ?? 0;
  const stageText = () => {
    if (!running) return "";
    if (running.waiting) return t("capture.hq.waiting");
    if (running.step === "train") return running.iter !== undefined ? t("capture.hq.train", { i: running.iter, n: running.preset === "high" ? 30000 : 8000, k: running.splats ?? 0 }) : t("capture.hq.seed");
    return t(running.step === "solve" ? "capture.hq.solve" : "capture.hq.decode");
  };
  return (
    <div className="capture__hq" data-status={state.status} data-step={running?.step} data-stats={state.status === "done" ? JSON.stringify({ frames: state.result.frames, registered: state.result.registered, splats: state.result.splats, seconds: state.result.seconds, coverage: state.result.coverage }) : undefined}>
      {kept && <p className="capture__muted">{t("capture.hq.hint")}</p>}
      {kept && !running && verdict && (
        <>
          {verdict.level !== "blocked" && <p className="capture__muted" data-estimate={sec}>{t("capture.hq.estimate", { time: sec < 90 ? t("capture.hq.time.s", { n: sec }) : t("capture.hq.time.min", { n: Math.round(sec / 60) }) })}</p>}
          {verdict.reasons.map((r) => (
            <p key={r} role="note" className="capture__problem" data-hq-reason={r}>
              {t(HQ_REASONS[r])}
            </p>
          ))}
        </>
      )}
      {kept && !running && (
        <p>
          <select value={preset} onChange={(e) => setPreset(e.target.value as TrainPreset)} aria-label={t("capture.hq.run")}>
            <option value="draft">{t("capture.hq.draft")}</option>
            <option value="high">{t("capture.hq.high")}</option>
          </select>{" "}
          <button type="button" className="capture__button" disabled={verdict?.level === "blocked"} onClick={() => void start(kept, preset)}>
            {t("capture.hq.run")}
          </button>
        </p>
      )}
      {running && (
        <>
          <p role="status">{stageText()}</p>
          <progress className="capture__bar" max={1} value={running.waiting ? undefined : running.overall} aria-label={t("capture.hq.run")} />
          <p>
            <button type="button" className="capture__button capture__button--quiet" onClick={cancel}>
              {t("capture.cancel")}
            </button>
          </p>
        </>
      )}
      {running?.coverage && <CoverageNote t={t} coverage={running.coverage} />}
      {state.status === "failed" && (
        <p className="capture__problem" role="alert">
          {t(errorKey(state.code))}
        </p>
      )}
      <HqResultView t={t} hq={hq} name={name} />
    </div>
  );
}

/** The finished splat of this run (or opened from the saved ones) with its viewer, and the builds kept in this browser. */
function HqResultView({ t, hq, name }: { t: Translate; hq: ReturnType<typeof useHqBuild>; name: string }) {
  const { state, saved, resume, open, discard } = hq;
  const running = state.status === "running";
  const when = (b: SavedBuild) => new Date(b.startedAt).toLocaleString();
  // the clean-up changes only what is shown and downloaded: the saved checkpoint stays as it was trained
  const [clean, setClean] = useState<"idle" | "working" | "failed" | { ply: Uint8Array; from: number; to: number }>("idle");
  const jobId = state.status === "done" ? state.jobId : "";
  useEffect(() => setClean("idle"), [jobId]);
  const shown = state.status === "done" ? (typeof clean === "object" ? clean.ply : state.result.ply) : undefined;
  async function cleanUp() {
    if (state.status !== "done") return;
    setClean("working");
    try {
      const [{ cleanSplatFile }, { readSplatPly }] = await Promise.all([import("../jobs/runSplatCleanup"), import("../splat/ply")]);
      const from = readSplatPly(state.result.ply).count;
      const ply = await cleanSplatFile(state.result.ply, storageSupported() ? opfsBlobs() : memoryBlobs());
      setClean({ ply, from, to: readSplatPly(ply).count });
    } catch {
      setClean("failed");
    }
  }
  return (
    <>
      {state.status === "done" && (
        <>
          <p role="status" className="capture__verdict capture__verdict--ready">
            {t("capture.hq.done", { n: state.result.splats, r: state.result.registered, f: state.result.frames, s: Math.round(Object.values(state.result.seconds).reduce((a, b) => a + b, 0)) })}
          </p>
          {state.result.coverage && <CoverageNote t={t} coverage={state.result.coverage} />}
          {state.result.registered / state.result.frames < 0.9 && (
            <p role="note" className="capture__problem">
              {t("capture.hq.few", { r: state.result.registered, f: state.result.frames })}
            </p>
          )}
          <p>
            <button type="button" className="capture__button capture__button--quiet" onClick={() => saveBlob(new Blob([shown as BlobPart], { type: "application/octet-stream" }), `${name}-splat.ply`)}>
              {t("capture.hq.download")}
            </button>{" "}
            <button type="button" className="capture__button capture__button--quiet" disabled={clean === "working"} onClick={() => void cleanUp()}>
              {t(clean === "working" ? "capture.splat.cleaning" : "capture.splat.clean")}
            </button>
          </p>
          {typeof clean === "object" && (
            <p role="status" className="capture__verdict capture__verdict--ready">
              {t("capture.splat.cleaned", { from: clean.from, to: clean.to })}
            </p>
          )}
          {clean === "failed" && (
            <p className="capture__problem" role="alert">
              {t("capture.splat.err")}
            </p>
          )}
          <Suspense fallback={<p role="status">{t("capture.checking")}</p>}>
            <ModelStudio key={shown!.byteLength} t={t} splat={shown} splatUp={state.result.coverage?.up} baseName={name} busy={false} />
          </Suspense>
        </>
      )}
      {saved.length > 0 && (
        <section aria-label={t("capture.hq.saved")}>
          <h4>{t("capture.hq.saved")}</h4>
          <ul className="capture__saved">
            {saved.map((b) => (
              <li key={b.id} data-state={b.state}>
                {t("capture.hq.row", { when: when(b), preset: t(b.preset === "high" ? "capture.hq.highShort" : "capture.hq.draftShort"), n: b.stepsDone, steps: STEPS })}{" "}
                {b.state === "succeeded" ? (
                  <button type="button" className="capture__button capture__button--quiet" disabled={running} onClick={() => void open(b)}>
                    {t("capture.hq.open")}
                  </button>
                ) : (
                  <button type="button" className="capture__button capture__button--quiet" disabled={running || b.state === "running"} onClick={() => void resume(b)}>
                    {t("capture.hq.resume")}
                  </button>
                )}{" "}
                <button type="button" className="capture__button capture__button--quiet" disabled={running || b.state === "running"} onClick={() => void discard(b.id)}>
                  {t("capture.hq.discard")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
