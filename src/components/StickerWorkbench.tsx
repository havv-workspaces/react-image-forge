// The Sticker tab: drop pictures, choose how they become stickers, download, copy or share the results.
import { Button, IconButton, saveBlob, Slider, useToast } from "@workspaces/shared";
import { AlertCircle, CheckCircle2, Contrast, Copy, Download, Share2, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { useAiJobsContext } from "../ai/AiJobsContext";
import { chooseBackgroundModel, loadBackgroundChoice, pageModelEnv, saveBackgroundChoice } from "../ai/choose-model";
import { BACKGROUND_MODELS, type BackgroundChoice } from "../ai/models";
import { fmtBytes } from "../format";
import type { Translate } from "../i18n";
import { renderSticker } from "../sticker/api";
import { PRESETS, type StickerTarget } from "../sticker/presets";
import { canCopyPng, canShareFile, copyPng } from "../sticker/share";
import { signature, useStickers, type StickerItem } from "../sticker/StickersContext";
import { ERROR_KEYS } from "./AiWorkbench";
import { Cat } from "./Cat";
import { DropZone } from "./DropZone";
import { Privacy } from "./Privacy";

const TARGETS: Record<StickerTarget, string> = { telegram: "Telegram", whatsapp: "WhatsApp", facebook: "Facebook", instagram: "Instagram" };

function StickerCard({ t, item, dark, onDark }: { t: Translate; item: StickerItem; dark: boolean; onDark: () => void }) {
  const { options, remove, retry, cutJob } = useStickers();
  const { cancel } = useAiJobsContext();
  const toast = useToast();
  const job = options.cut ? cutJob(item) : undefined;
  const out = item.output;
  // a result is offered only when it is what is chosen now
  const current = out && signature(out.options) === signature(options) ? out : undefined;
  const code = item.code ?? (job?.status === "error" ? job.code : undefined);
  const cancelled = job?.status === "cancelled";
  const live = job && (job.status === "queued" || job.status === "download" || job.status === "run");
  const status = code ? "error" : cancelled ? "cancelled" : current ? "done" : job?.status === "queued" || job?.status === "download" ? job.status : "run";
  const dl = job?.downloaded;
  const dlText = !dl ? t("ai.preparing") : dl.cached ? t("ai.loadingSaved") : t("ai.downloading", { loaded: fmtBytes(dl.loaded), total: fmtBytes(dl.total) });
  const share = current ? new File([current.blob], current.name, { type: current.blob.type }) : null;
  const preset = current ? PRESETS[current.options.target] : null;

  const copy = () => {
    if (!current) return;
    const o = current.options;
    const source = o.cut ? job?.result?.blob : item.file;
    const png =
      current.blob.type === "image/png"
        ? Promise.resolve(current.blob)
        : renderSticker({ file: source!, cut: o.cut, target: o.target, stroke: o.stroke, corners: o.corners, as: "png" }).then((r) => {
            if (!r.ok) throw new Error(r.code);
            return r.value.blob;
          });
    copyPng(png).then(
      () => toast.show(t("sticker.copied")),
      () => toast.show(t("sticker.copyFailed")),
    );
  };
  const shareIt = () => {
    navigator.share({ files: [share!] }).catch((e) => {
      if (!(e instanceof DOMException && e.name === "AbortError")) toast.show(t("sticker.shareFailed")); // closing the sheet is not an error
    });
  };

  return (
    <li className="job card" data-status={status} aria-busy={status === "download" || status === "run"}>
      <div className="job__head">
        <span className="job__name">{item.file.name}</span>
        <div className="job__actions">
          {live && <Button onClick={() => cancel(job.id)}>{t("ai.cancel")}</Button>}
          {(cancelled || code) && <Button onClick={() => retry(item.id)}>{t("sticker.retry")}</Button>}
          <IconButton label={t("row.remove", { name: item.file.name })} onClick={() => remove(item.id)}>
            <X size={20} aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      {status === "queued" && <p className="job__line">{t("row.queued")}</p>}
      {status === "download" && (
        <div className="ai__progress">
          <progress max={dl?.total ?? 1} value={dl?.loaded ?? 0} aria-label={dlText} />
          <span className="mono">{dlText}</span>
        </div>
      )}
      {status === "run" && (
        <div className="ai__progress">
          <progress aria-label={t("sticker.making")} />
          <span className="mono">{t("sticker.making")}</span>
        </div>
      )}
      {cancelled && <p className="job__line">{t("ai.cancelled")}</p>}
      {code && (
        <p className="alert" role="alert">
          <AlertCircle size={16} aria-hidden="true" /> {t(ERROR_KEYS[code] ?? "err.corrupt")}
        </p>
      )}
      {current && preset && (
        <div className="job__result">
          <div className="sticker__stage" data-dark={dark}>
            <img className="sticker__preview" decoding="async" src={current.url} alt={t("ai.preview", { name: current.name })} />
            <IconButton label={t("sticker.previewBg")} onClick={onDark}>
              <Contrast size={20} aria-hidden="true" />
            </IconButton>
          </div>
          <p className="job__line">
            <span className="mono">{current.width} × {current.height}</span> · <span className="mono">{preset.format.toUpperCase()} · {fmtBytes(current.blob.size)}</span>
          </p>
          {current.overLimit ? (
            <p className="alert" role="alert">
              <TriangleAlert size={16} aria-hidden="true" /> {t("sticker.overLimit", { size: fmtBytes(current.blob.size), platform: TARGETS[preset.target] })}
            </p>
          ) : preset.official ? (
            <p className="job__line sticker__ok">
              <CheckCircle2 size={16} aria-hidden="true" /> {t("sticker.meets", { platform: TARGETS[preset.target] })}
            </p>
          ) : (
            <p className="insp__note">{t("sticker.unofficial")}</p>
          )}
          {current.enlarged && <p className="insp__note">{t("sticker.soft")}</p>}
          <div className="ai__actions">
            <Button variant="primary" className="btn--dl" aria-label={t("ai.downloadFile", { name: current.name })} onClick={() => saveBlob(current.blob, current.name)}>
              <Download size={20} aria-hidden="true" />
              <span>{t("row.downloadShort")}</span>
            </Button>
            {canCopyPng() && (
              <Button onClick={copy}>
                <Copy size={18} aria-hidden="true" />
                <span>{t("sticker.copy")}</span>
              </Button>
            )}
            {share && canShareFile(share) && (
              <Button onClick={shareIt}>
                <Share2 size={18} aria-hidden="true" />
                <span>{t("sticker.share")}</span>
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function StickerWorkbench({ t }: { t: Translate }) {
  const { items, options, setOptions, add, clear, recut } = useStickers();
  const [choice, setChoice] = useState<BackgroundChoice>(() => chooseBackgroundModel({ ...pageModelEnv(), stored: loadBackgroundChoice() }));
  const [dark, setDark] = useState(true); // dark first: the white outline has to be seen
  const made = items.filter((i) => i.output && signature(i.output.options) === signature(options));
  // corners cannot change a picture that already has see-through parts. That is a fact of the file, so a result that
  // is being redrawn still tells it.
  const noCorners = items.length > 0 && items.every((i) => i.output && !i.output.options.cut && i.output.transparentInput);

  const pick = (c: BackgroundChoice) => {
    setChoice(c);
    saveBackgroundChoice(c);
    recut();
  };

  return (
    <>
      <div className="side">
        <DropZone t={t} onFiles={add} />
        <Privacy t={t} />
        <section className="options options--ai card" aria-label={t("mode.sticker")}>
          <fieldset className="ai__group">
            <legend>{t("sticker.kind")}</legend>
            {([true, false] as const).map((cut) => (
              <label key={String(cut)} className="ai__choice">
                <input type="radio" name="sticker-kind" checked={options.cut === cut} onChange={() => setOptions({ cut })} />
                <span>{t(cut ? "sticker.cut" : "sticker.keep")}</span>
              </label>
            ))}
          </fieldset>
          {options.cut && (
            <fieldset className="ai__group">
              <legend>{t("ai.model")}</legend>
              {(["quality", "fast"] as const).map((c) => (
                <label key={c} className="ai__choice">
                  <input type="radio" name="sticker-model" checked={choice === c} onChange={() => pick(c)} />
                  <span>{t(c === "quality" ? "ai.modelQuality" : "ai.modelFast", { size: fmtBytes(BACKGROUND_MODELS[c].bytes) })}</span>
                </label>
              ))}
              <p className="insp__note">{t("ai.firstUse", { size: fmtBytes(BACKGROUND_MODELS[choice].bytes), license: BACKGROUND_MODELS[choice].license })}</p>
            </fieldset>
          )}
          <fieldset className="ai__group">
            <legend>{t("sticker.useFor")}</legend>
            {(Object.keys(TARGETS) as StickerTarget[]).map((target) => (
              <label key={target} className="ai__choice">
                <input type="radio" name="sticker-target" checked={options.target === target} onChange={() => setOptions({ target })} />
                <span>{TARGETS[target]}</span>
              </label>
            ))}
          </fieldset>
          <Slider label={t("sticker.outline")} value={options.stroke} min={0} max={24} step={1} defaultValue={8} onChange={(stroke) => setOptions({ stroke })} />
          {!options.cut && (
            <fieldset className="ai__group" disabled={noCorners}>
              <legend>{t("sticker.corners")}</legend>
              {(["square", "round"] as const).map((corners) => (
                <label key={corners} className="ai__choice">
                  <input type="radio" name="sticker-corners" checked={options.corners === corners} onChange={() => setOptions({ corners })} />
                  <span>{t(corners === "square" ? "sticker.square" : "sticker.round")}</span>
                </label>
              ))}
            </fieldset>
          )}
          <p className="insp__note">{t("ai.local")}</p>
        </section>
      </div>
      <div className="results">
        <p className="sr-only" role="status">
          {items.length > 0 ? t("sticker.ready", { done: made.length, n: items.length }) : ""}
        </p>
        {items.length === 0 ? (
          <section className="empty" aria-labelledby="sticker-empty">
            <Cat />
            <h2 id="sticker-empty" className="empty__title">
              {t("sticker.empty")}
            </h2>
            <p className="insp__note">{t("ai.emptyHint")}</p>
          </section>
        ) : (
          <section className="list" aria-labelledby="sticker-list-title">
            <div className="list__head">
              <h2 id="sticker-list-title" className="list__title">
                {t("list.title")} <span className="list__count mono">{t("list.count", { n: items.length })}</span>
              </h2>
              <Button onClick={clear}>{t("list.clear")}</Button>
            </div>
            <ul className="rows">
              {items.map((item) => (
                <StickerCard key={item.id} t={t} item={item} dark={dark} onDark={() => setDark((d) => !d)} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
