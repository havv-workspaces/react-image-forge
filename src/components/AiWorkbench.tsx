import { Button, IconButton, saveBlob } from "@workspaces/shared";
import { AlertCircle, CheckCircle2, Cpu, Download, X, Zap } from "lucide-react";
import { memo, useState } from "react";
import { useAiJobsContext } from "../ai/AiJobsContext";
import { chooseBackgroundModel, loadBackgroundChoice, pageModelEnv, saveBackgroundChoice } from "../ai/choose-model";
import type { AiJob } from "../ai/jobsState";
import { BACKGROUND_MODELS, UPSCALE_MODEL, type BackgroundChoice } from "../ai/models";
import { kindsOf } from "../ai/names";
import { fmtBytes } from "../format";
import type { Key, Translate } from "../i18n";
import { Cat } from "./Cat";
import { DropZone } from "./DropZone";
import { Privacy } from "./Privacy";

type Kind = "removeBg" | "upscale";

interface Props {
  t: Translate;
  kind: Kind;
}

export const ERROR_KEYS: Record<string, Key> = {
  no_subject: "err.no_subject",
  inpaint_empty: "err.inpaint_empty",
  inpaint_too_many: "err.inpaint_too_many",
  inpaint_too_large: "err.inpaint_too_large",
  encode_failed: "err.encode_failed",
  ai_failed: "err.ai_failed",
  ai_too_large: "err.ai_too_large",
  model_unavailable: "err.model_unavailable",
  model_corrupt: "err.model_corrupt",
  // the build/preview hint is for developers only: a deployed site shows the plain message
  ai_assets_missing: import.meta.env.DEV ? "err.ai_assets_missing_dev" : "err.ai_assets_missing",
  too_large: "err.too_large",
  too_many_pixels: "err.too_many_pixels",
  corrupt: "err.corrupt",
  worker_timeout: "err.worker_timeout",
  worker_crashed: "err.worker_crashed",
};

const JobCard = memo(function JobCard({ t, job, onCancel, onRemove }: { t: Translate; job: AiJob; onCancel: (id: string) => void; onRemove: (id: string) => void }) {
  const live = job.status === "queued" || job.status === "download" || job.status === "run";
  const percent = Math.round(job.progress * 100);
  const dl = job.downloaded;
  // bytes read back from the copy saved on this device are not a download: say so
  const dlText = !dl ? t("ai.preparing") : dl.cached ? t("ai.loadingSaved") : t("ai.downloading", { loaded: fmtBytes(dl.loaded), total: fmtBytes(dl.total) });
  return (
    <li className="job card" data-status={job.status} aria-busy={job.status === "download" || job.status === "run"}>
      <div className="job__head">
        <span className="job__name">{job.file.name}</span>
        <div className="job__actions">
          {job.status === "done" && job.result && (
            <Button variant="primary" className="btn--dl" aria-label={t("ai.downloadFile", { name: job.result.name })} onClick={() => saveBlob(job.result!.blob, job.result!.name)}>
              <Download size={20} aria-hidden="true" />
              <span>{t("row.downloadShort")}</span>
            </Button>
          )}
          {live && <Button onClick={() => onCancel(job.id)}>{t("ai.cancel")}</Button>}
          <IconButton label={t("row.remove", { name: job.file.name })} onClick={() => onRemove(job.id)}>
            <X size={20} aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      {job.status === "queued" && <p className="job__line">{t("row.queued")}</p>}
      {job.status === "download" && (
        <div className="ai__progress">
          <progress max={dl?.total ?? 1} value={dl?.loaded ?? 0} aria-label={dlText} />
          <span className="mono">{dlText}</span>
        </div>
      )}
      {job.status === "run" && (
        <div className="ai__progress">
          <progress max={100} value={percent} aria-label={t("ai.working", { percent })} />
          <span className="mono">{t("ai.working", { percent })}</span>
        </div>
      )}
      {job.mode && (job.status === "run" || job.status === "done") && (
        <p className="ai__mode" data-mode={job.mode}>
          {job.mode === "gpu" ? <Zap size={16} aria-hidden="true" /> : <Cpu size={16} aria-hidden="true" />}
          <span>{t(job.mode === "gpu" ? "ai.modeGpu" : "ai.modeCpu")}</span>
        </p>
      )}
      {job.status === "cancelled" && <p className="job__line">{t("ai.cancelled")}</p>}
      {job.status === "error" && (
        <p className="alert" role="alert">
          <AlertCircle size={16} aria-hidden="true" /> {t(ERROR_KEYS[job.code ?? ""] ?? "err.ai_failed")}
        </p>
      )}
      {job.status === "done" && job.result && (
        <div className="job__result">
          <img className="job__preview" decoding="async" src={job.result.url} alt={t("ai.preview", { name: job.result.name })} />
          <p className="job__line">
            <CheckCircle2 size={16} aria-hidden="true" /> {job.result.name} · <span className="mono">{job.result.width} × {job.result.height}</span> · <span className="mono">{fmtBytes(job.result.bytes)}</span>
          </p>
        </div>
      )}
    </li>
  );
});

/** Remove background / Upscale: its own drop area, options and result cards; nothing here touches the Convert list. */
export function AiWorkbench({ t, kind }: Props) {
  const { jobs, add: onAdd, cancel: onCancel, remove: onRemove, clear } = useAiJobsContext();
  const [choice, setChoice] = useState<BackgroundChoice>(() => chooseBackgroundModel({ ...pageModelEnv(), stored: loadBackgroundChoice() }));
  const [factor, setFactor] = useState<2 | 4>(2);
  const mine = jobs.filter((j) => kindsOf(kind).includes(j.kind));
  const model = kind === "removeBg" ? BACKGROUND_MODELS[choice] : UPSCALE_MODEL;

  const pick = (c: BackgroundChoice) => {
    setChoice(c);
    saveBackgroundChoice(c);
  };
  const onFiles = (files: File[]) => (kind === "removeBg" ? onAdd(files, "removeBg", choice) : onAdd(files, factor === 2 ? "upscale2" : "upscale4"));

  return (
    <>
      <div className="side">
        <DropZone t={t} onFiles={onFiles} />
        <Privacy t={t} />
        <section className="options options--ai card" aria-label={t(kind === "removeBg" ? "mode.removeBg" : "mode.upscale")}>
          {kind === "removeBg" ? (
            <fieldset className="ai__group">
              <legend>{t("ai.model")}</legend>
              {(["quality", "fast"] as const).map((c) => (
                <label key={c} className="ai__choice">
                  <input type="radio" name="ai-model" checked={choice === c} onChange={() => pick(c)} />
                  <span>{t(c === "quality" ? "ai.modelQuality" : "ai.modelFast", { size: fmtBytes(BACKGROUND_MODELS[c].bytes) })}</span>
                </label>
              ))}
            </fieldset>
          ) : (
            <fieldset className="ai__group">
              <legend>{t("ai.factor")}</legend>
              {([2, 4] as const).map((f) => (
                <label key={f} className="ai__choice">
                  <input type="radio" name="ai-factor" checked={factor === f} onChange={() => setFactor(f)} />
                  <span>{f}x</span>
                </label>
              ))}
              <p className="insp__note">{t("ai.limit16")}</p>
            </fieldset>
          )}
          <p className="insp__note">{t("ai.local")}</p>
          <p className="insp__note">{t("ai.firstUse", { size: fmtBytes(model.bytes), license: model.license })}</p>
        </section>
      </div>
      <div className="results">
        {mine.length === 0 ? (
          <section className="empty" aria-labelledby="ai-empty">
            <Cat />
            <h2 id="ai-empty" className="empty__title">
              {t(kind === "removeBg" ? "ai.emptyRemoveBg" : "ai.emptyUpscale")}
            </h2>
            <p className="insp__note">{t("ai.emptyHint")}</p>
          </section>
        ) : (
          <section className="list" aria-labelledby="ai-list-title">
            <div className="list__head">
              <h2 id="ai-list-title" className="list__title">
                {t("list.title")} <span className="list__count mono">{t("list.count", { n: mine.length })}</span>
              </h2>
              <Button onClick={() => clear(mine.map((j) => j.id))}>{t("list.clear")}</Button>
            </div>
            <ul className="rows">
              {mine.map((j) => (
                <JobCard key={j.id} t={t} job={j} onCancel={onCancel} onRemove={onRemove} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
