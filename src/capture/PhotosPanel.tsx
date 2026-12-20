import { X } from "lucide-react";
import { DropZone } from "../components/DropZone";
import { Privacy } from "../components/Privacy";
import type { Translate } from "../i18n";
import type { DeviceVerdict } from "./capability";
import { Fast3dPanel } from "./Fast3dPanel";
import { qcMessageKey } from "./messages";
import { MAX_PHOTOS, usePhotos, type PhotoItem } from "./usePhotos";

const sizeText = (t: Translate, i: PhotoItem) => (i.width && i.height ? t("capture.size", { w: i.width, h: i.height }) : "");

/** Photos of the object, each with its quality check, and the choice of which one to build from. */
export function PhotosPanel({ t, verdict }: { t: Translate; verdict: DeviceVerdict | null }) {
  const { items, add, remove, pick, overflow, mainId, bestId } = usePhotos();
  const settled = items.length > 0 && items.every((i) => i.status !== "checking");
  const usable = items.filter((i) => i.status === "ready" && i.qc && i.qc.level !== "error").length;

  return (
    <section className="capture__photos" aria-labelledby="capture-photos">
      <h3 id="capture-photos">{t("capture.photos")}</h3>
      <p className="capture__muted">{t("capture.photos.hint")}</p>
      <DropZone t={t} onFiles={add} />
      <Privacy t={t} />
      {overflow && <p role="status">{t("capture.tooMany", { n: MAX_PHOTOS })}</p>}
      {settled && (
        <p role="status" className="capture__summary">
          {usable > 0 ? t("capture.summary", { ok: usable, n: items.length }) : t("capture.summary.none")}
        </p>
      )}
      {items.length > 0 && (
        <ul className="capture__list">
          {items.map((i) => {
            const level = i.status === "ready" ? (i.qc?.level ?? "ok") : i.status === "failed" ? "error" : "checking";
            return (
              <li key={i.id} className="capture__photo" data-level={level} data-sharpness={i.qc ? i.qc.sharpness.toFixed(2) : undefined} data-main={i.id === mainId ? "true" : undefined}>
                {i.previewUrl ? <img src={i.previewUrl} alt="" width={72} height={72} /> : <div className="capture__ph" aria-hidden="true" />}
                <div className="capture__info">
                  <p className="capture__name" title={i.name}>
                    {i.name}
                  </p>
                  <p className="capture__muted">{sizeText(t, i)}</p>
                  {i.status === "checking" && <p className="capture__muted">{t("capture.checkingPhoto")}</p>}
                  {i.status === "failed" && <p className="capture__problem">{t(i.error === "too_large" ? "capture.photoTooLarge" : "capture.photoFailed")}</p>}
                  {i.qc && (
                    <>
                      <p>
                        <span className={`capture__chip capture__chip--${i.qc.level}`}>{t(`capture.level.${i.qc.level}`)}</span>
                        {i.id === bestId && usable > 1 && <span className="capture__chip capture__chip--best">{t("capture.best")}</span>}
                      </p>
                      {i.qc.checks.length > 0 && (
                        <ul className="capture__problems">
                          {i.qc.checks.map((c) => (
                            <li key={c.code}>{t(qcMessageKey(c))}</li>
                          ))}
                        </ul>
                      )}
                      {i.qc.level !== "error" && (
                        <label className="capture__use">
                          <input type="radio" name="capture-main" checked={i.id === mainId} onChange={() => pick(i.id)} /> {t("capture.use", { name: i.name })}
                        </label>
                      )}
                    </>
                  )}
                </div>
                <button type="button" className="capture__remove" aria-label={t("row.remove", { name: i.name })} onClick={() => remove(i.id)}>
                  <X size={16} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Fast3dPanel t={t} photo={items.find((i) => i.id === mainId) ?? null} verdict={verdict} />
    </section>
  );
}
