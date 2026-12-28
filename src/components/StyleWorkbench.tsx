// The Style tab: open one picture, choose a look, adjust it, download. The state is useStyle's.
import { Button, Slider, useToast } from "@workspaces/shared";
import { AlertCircle, Download, Eye, Wand2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { STYLE_MODELS } from "../ai/models";
import { fmtBytes } from "../format";
import type { Key, Translate } from "../i18n";
import { mix } from "../style/compose";
import { firstFrame, moveFrame, resizeFrame, type Frame } from "../style/frame";
import { PAINTINGS, styleSpec, type StyleId } from "../style/styles";
import { useStyle, type StylePicture } from "../style/useStyle";
import { ERROR_KEYS } from "./AiWorkbench";
import { Cat } from "./Cat";
import { DropZone } from "./DropZone";
import { Privacy } from "./Privacy";

const NAMES: Record<StyleId, Key> = {
  pen: "style.pen",
  sketch: "style.sketch",
  cartoon: "style.cartoon",
  comic: "style.comic",
  portrait: "style.portrait",
  oil: "style.oil",
  watercolour: "style.watercolour",
  pixel: "style.pixel",
  painter: "style.painter",
  colour: "style.colour",
};
/** The longest side of the picture on screen. */
const SHOWN_SIDE = 1600;

function paint(canvas: HTMLCanvasElement, rgba: Uint8ClampedArray, width: number, height: number): void {
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
}

function paintBitmap(canvas: HTMLCanvasElement, picture: StylePicture): void {
  const scale = Math.min(1, SHOWN_SIDE / Math.max(picture.width, picture.height));
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  canvas.getContext("2d")!.drawImage(picture.bitmap, 0, 0, canvas.width, canvas.height);
}

/** The picture with the square the portrait works on: drag it, or move it with the arrow keys. */
function Source({ t, picture, frame, onFrame }: { t: Translate; picture: StylePicture; frame: Frame; onFrame: (f: Frame, done: boolean) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; frame: Frame } | null>(null);
  useEffect(() => void (canvas.current && paintBitmap(canvas.current, picture)), [picture]);
  const percent = (v: number, of: number) => `${(100 * v) / of}%`;
  const at = (e: ReactPointerEvent) => {
    const k = picture.width / canvas.current!.getBoundingClientRect().width;
    return { x: e.clientX * k, y: e.clientY * k };
  };
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, ...at(e), frame };
  };
  const moved = (e: ReactPointerEvent) => {
    const from = drag.current!;
    const now = at(e);
    return moveFrame(from.frame, now.x - from.x, now.y - from.y, picture.width, picture.height);
  };
  const move = (e: ReactPointerEvent) => drag.current?.id === e.pointerId && onFrame(moved(e), false);
  const up = (e: ReactPointerEvent) => {
    if (drag.current?.id !== e.pointerId) return;
    onFrame(moved(e), true);
    drag.current = null;
  };
  const key = (e: KeyboardEvent) => {
    const step = Math.max(1, Math.round(frame.side / 20));
    const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = by[e.key];
    if (!d) return;
    e.preventDefault();
    onFrame(moveFrame(frame, d[0], d[1], picture.width, picture.height), true);
  };
  return (
    <div className="style__source style__clip">
      <canvas ref={canvas} role="img" aria-label={t("style.source")} />
      <div
        className="style__frame"
        data-testid="frame"
        tabIndex={0}
        role="group"
        aria-label={`${t("style.frame")}. ${t("style.frameKeys")}`}
        style={{ left: percent(frame.x, picture.width), top: percent(frame.y, picture.height), width: percent(frame.side, picture.width), height: percent(frame.side, picture.height) }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={key}
      />
    </div>
  );
}

export function StyleWorkbench({ t }: { t: Translate }) {
  const { picture, style, options, result, busy, error, needsDownload, stale, open, choose, set, apply, cancel, download, styles } = useStyle();
  const toast = useToast();
  const [original, setOriginal] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const spec = style ? styleSpec(style) : null;
  const model = spec?.model ? STYLE_MODELS[spec.model] : null;
  const frame = picture ? (options.frame ?? firstFrame(picture.width, picture.height)) : null;

  useEffect(() => {
    const el = canvas.current;
    if (!el || !picture) return;
    if (result) paint(el, original ? result.base : mix(result.base, result.rgba, options.strength), result.width, result.height);
    else paintBitmap(el, picture);
  }, [picture, result, options.strength, original, busy]);

  const onFiles = (files: File[]) => {
    if (files.length > 1) toast.show(t("obj.oneOnly"));
    if (files[0]) void open(files[0]);
  };
  const busyText = !busy
    ? ""
    : busy.phase === "waiting"
      ? t("row.queued")
      : busy.phase === "run"
        ? t("style.making")
        : busy.cached
          ? t("ai.loadingSaved")
          : t("ai.downloading", { loaded: fmtBytes(busy.loaded), total: fmtBytes(busy.total) });

  return (
    <>
      <div className="side">
        <DropZone t={t} onFiles={onFiles} />
        <Privacy t={t} />
        <section className="options options--ai card" aria-label={t("mode.style")}>
          <fieldset className="style__kinds">
            <legend className="sr-only">{t("style.kind")}</legend>
            {styles.map(({ id }) => (
              <label key={id} className="style__kind">
                <input type="radio" name="style-kind" checked={style === id} onChange={() => choose(id)} />
                <img src={`/styles/thumbs/${id}.webp`} alt="" width={160} height={160} />
                <span>{t(NAMES[id])}</span>
              </label>
            ))}
          </fieldset>
          {spec?.control === "painting" && (
            <fieldset className="style__kinds style__kinds--paintings">
              <legend className="sr-only">{t("style.painting")}</legend>
              {PAINTINGS.map((p) => (
                <label key={p} className="style__kind">
                  <input type="radio" name="style-painting" checked={options.painting === p} onChange={() => set({ painting: p })} />
                  <img src={`/styles/${p}.webp`} alt="" width={160} height={160} />
                  <span>{t(`style.${p}`)}</span>
                </label>
              ))}
            </fieldset>
          )}
          {spec?.control === "painting" && (
            <label className="ai__choice">
              <input type="checkbox" checked={options.paintingColours} onChange={(e) => set({ paintingColours: e.target.checked })} />
              <span>{t("style.paintingColours")}</span>
            </label>
          )}
          {style && <Slider label={t("style.strength")} value={Math.round(options.strength * 100)} min={0} max={100} step={5} defaultValue={100} onChange={(v) => set({ strength: v / 100 })} />}
          {spec?.control === "brush" && <Slider label={t("style.brush")} value={options.brush} min={2} max={8} step={1} defaultValue={4} onChange={(brush) => set({ brush })} />}
          {spec?.control === "cells" && (
            <>
              <Slider label={t("style.cells")} value={options.cells} min={48} max={256} step={8} defaultValue={128} onChange={(cells) => set({ cells })} />
              <Slider label={t("style.colours")} value={options.colours} min={8} max={48} step={4} defaultValue={24} onChange={(colours) => set({ colours })} />
            </>
          )}
          {spec?.control === "weight" && (
            <Slider label={t("style.weight")} value={Math.round(options.weight * 100)} min={50} max={150} step={10} defaultValue={100} onChange={(v) => set({ weight: v / 100 })} />
          )}
          {spec?.control === "frame" && picture && frame && (
            <>
              <Slider
                label={t("style.frameSize")}
                value={frame.side}
                min={Math.min(64, picture.width, picture.height)}
                max={Math.min(picture.width, picture.height)}
                step={1}
                defaultValue={firstFrame(picture.width, picture.height).side}
                onChange={(side) => set({ frame: resizeFrame(frame, side, picture.width, picture.height) })}
              />
              <p className="insp__note">{t("style.frameHint")}</p>
            </>
          )}
          {style === "colour" && <p className="insp__note">{t("style.guess")}</p>}
          <p className="insp__note">{t("ai.local")}</p>
          {model && <p className="insp__note">{t("ai.firstUse", { size: fmtBytes(model.bytes), license: model.license })}</p>}
        </section>
      </div>
      <div className="results">
        {error && (
          <p className="alert" role="alert">
            <AlertCircle size={16} aria-hidden="true" /> {t(ERROR_KEYS[error] ?? "err.ai_failed")}
          </p>
        )}
        {!picture ? (
          <section className="empty" aria-labelledby="style-empty">
            <Cat />
            <h2 id="style-empty" className="empty__title">
              {t("style.empty")}
            </h2>
            <p className="insp__note">{t("ai.emptyHint")}</p>
          </section>
        ) : (
          <section className="style__view card" aria-label={picture.name}>
            {style === "portrait" && frame && <Source t={t} picture={picture} frame={frame} onFrame={(f, done) => set({ frame: f }, done)} />}
            <canvas ref={canvas} hidden={style === "portrait" && !result} data-testid="result" data-state={result ? result.signature : "original"} role="img" aria-label={t("style.canvas")} />
            {busy && (
              <div className="ai__progress">
                <progress max={busy.phase === "download" ? busy.total : undefined} value={busy.phase === "download" ? busy.loaded : undefined} aria-label={busyText} />
                <span className="mono">{busyText}</span>
              </div>
            )}
            <p className="sr-only" role="status">
              {busy ? busyText : result ? t("style.done") : ""}
            </p>
            <div className="ai__actions">
              {needsDownload && model && (
                <Button variant="primary" onClick={apply}>
                  <Wand2 size={18} aria-hidden="true" />
                  <span>{t("style.get", { size: fmtBytes(model.bytes) })}</span>
                </Button>
              )}
              {stale && (
                <Button variant="primary" onClick={apply}>
                  <Wand2 size={18} aria-hidden="true" />
                  <span>{t("style.apply")}</span>
                </Button>
              )}
              {busy && <Button onClick={cancel}>{t("ai.cancel")}</Button>}
              <Button
                disabled={!result}
                aria-pressed={original}
                onPointerDown={() => setOriginal(true)}
                onPointerUp={() => setOriginal(false)}
                onPointerLeave={() => setOriginal(false)}
                onKeyDown={(e) => (e.key === " " || e.key === "Enter") && setOriginal(true)}
                onKeyUp={() => setOriginal(false)}
                onBlur={() => setOriginal(false)}
              >
                <Eye size={18} aria-hidden="true" />
                <span>{t("obj.original")}</span>
              </Button>
              <Button disabled={!result || !!busy} onClick={() => void download()}>
                <Download size={18} aria-hidden="true" />
                <span>{t("obj.download")}</span>
              </Button>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
