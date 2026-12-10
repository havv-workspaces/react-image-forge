import { useId } from "react";
import { formatLabel, LOSSY_TARGETS, WRITABLE_FORMATS } from "../formats";
import type { Translate } from "../i18n";
import { SVG_MAX, SVG_MIN, TARGET_KB_MAX, type UiOptions } from "../options";

interface Props {
  t: Translate;
  value: UiOptions;
  showSvg: boolean;
  onChange: (patch: Partial<UiOptions>) => void;
  onTarget: (target: string) => void;
  onClearEdits: () => void;
}

export function OptionsBar({ t, value, showSvg, onChange, onTarget, onClearEdits }: Props) {
  const id = useId();
  const lossy = LOSSY_TARGETS.has(value.target);
  return (
    <section className="options card" aria-label={t("opts.title")}>
      <div className="field">
        <label htmlFor={`${id}-target`}>{t("opts.target")}</label>
        <select id={`${id}-target`} className="control" value={value.target} onChange={(e) => onTarget(e.target.value)}>
          {WRITABLE_FORMATS.map((f) => (
            <option key={f} value={f}>
              {formatLabel(f)}
            </option>
          ))}
        </select>
      </div>

      {lossy && (
        <div className="field field--grow">
          <label htmlFor={`${id}-q`}>
            {t("opts.quality")} <output className="mono" htmlFor={`${id}-q`}>{value.quality}</output>
          </label>
          <input
            id={`${id}-q`}
            className="range"
            type="range"
            min={1}
            max={100}
            step={1}
            value={value.quality}
            aria-describedby={`${id}-qn`}
            onChange={(e) => onChange({ quality: Number(e.target.value) })}
          />
          <span id={`${id}-qn`} className="sr-only">
            {t("opts.qualityNote")}
          </span>
        </div>
      )}

      {(value.target === "jpeg" || value.target === "webp") && (
        <div className="field field--num">
          <label htmlFor={`${id}-tk`}>{t("opts.targetSize")}</label>
          <input
            id={`${id}-tk`}
            className="control mono"
            type="number"
            inputMode="numeric"
            min={1}
            max={TARGET_KB_MAX}
            placeholder="—"
            value={value.targetKb}
            aria-describedby={`${id}-tkn`}
            onChange={(e) => onChange({ targetKb: e.target.value })}
          />
          <span id={`${id}-tkn`} className="sr-only">
            {t("opts.targetSizeNote")}
          </span>
        </div>
      )}

      <div className="field field--check">
        <input id={`${id}-rs`} className="check" type="checkbox" checked={value.resize} onChange={(e) => onChange({ resize: e.target.checked })} />
        <label htmlFor={`${id}-rs`}>{t("opts.resize")}</label>
      </div>

      {value.resize && (
        <>
          <div className="field field--num">
            <label htmlFor={`${id}-mw`}>{t("opts.maxWidth")}</label>
            <input id={`${id}-mw`} className="control mono" type="number" inputMode="numeric" min={1} max={65535} placeholder="—" value={value.maxWidth} onChange={(e) => onChange({ maxWidth: e.target.value })} />
          </div>
          <div className="field field--num">
            <label htmlFor={`${id}-mh`}>{t("opts.maxHeight")}</label>
            <input id={`${id}-mh`} className="control mono" type="number" inputMode="numeric" min={1} max={65535} placeholder="—" value={value.maxHeight} onChange={(e) => onChange({ maxHeight: e.target.value })} />
          </div>
        </>
      )}

      {showSvg && (
        <div className="field field--num">
          <label htmlFor={`${id}-sw`}>{t("opts.svgWidth")}</label>
          <input id={`${id}-sw`} className="control mono" type="number" inputMode="numeric" min={SVG_MIN} max={SVG_MAX} value={value.svgWidth} onChange={(e) => onChange({ svgWidth: e.target.value })} />
        </div>
      )}
      <div className="field field--grow">
        <button type="button" className="linkbtn" onClick={onClearEdits}>
          {t("opts.clearEdits")}
        </button>
      </div>
    </section>
  );
}
