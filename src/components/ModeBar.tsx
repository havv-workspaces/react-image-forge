import { ArrowLeftRight, Box, Eraser, ImageMinus, Maximize2, SlidersHorizontal, Sticker } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { CAPTURE_ENABLED, modeFromKey, modesFor, type Mode } from "../mode";
import type { Key, Translate } from "../i18n";

const ICONS: Record<Mode, ReactNode> = {
  convert: <ArrowLeftRight size={18} aria-hidden="true" />,
  edit: <SlidersHorizontal size={18} aria-hidden="true" />,
  removeBg: <ImageMinus size={18} aria-hidden="true" />,
  removeObject: <Eraser size={18} aria-hidden="true" />,
  sticker: <Sticker size={18} aria-hidden="true" />,
  upscale: <Maximize2 size={18} aria-hidden="true" />,
  capture: <Box size={18} aria-hidden="true" />,
};
const LABELS: Record<Mode, Key> = { convert: "mode.convert", edit: "mode.edit", removeBg: "mode.removeBg", removeObject: "mode.removeObject", sticker: "mode.sticker", upscale: "mode.upscale", capture: "mode.capture" };
const SHOWN = modesFor(CAPTURE_ENABLED);

interface Props {
  t: Translate;
  mode: Mode;
  onChange: (mode: Mode) => void;
}

/** What to do with the pictures: a tablist (arrow keys move and select, Home/End jump), one tab stop. */
export function ModeBar({ t, mode, onChange }: Props) {
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next = modeFromKey(mode, e.key, SHOWN);
    onChange(next);
    document.getElementById(`tab-${next}`)?.focus();
  }
  return (
    <div className="modebar" role="tablist" aria-label={t("mode.label")} onKeyDown={onKeyDown}>
      {SHOWN.map((m) => (
        <button key={m} id={`tab-${m}`} type="button" role="tab" aria-selected={m === mode} aria-controls="mode-panel" tabIndex={m === mode ? 0 : -1} className="modebar__tab" onClick={() => onChange(m)}>
          {ICONS[m]}
          <span>{t(LABELS[m])}</span>
        </button>
      ))}
    </div>
  );
}
