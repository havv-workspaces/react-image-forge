// The Remove object tab: draw over what should go, remove it, download. The canvas shows the session's pixels and a
// second one on top shows the selection.
import { Button, IconButton, Sheet, Slider, useToast } from "@workspaces/shared";
import { AlertCircle, Brush, Download, Eraser, Eye, Lasso, Maximize, Redo2, Undo2, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { INPAINT_MODEL } from "../ai/models";
import { fmtBytes } from "../format";
import type { Key, Translate } from "../i18n";
import { Gesture } from "../inpaint/gesture";
import type { Stroke } from "../inpaint/mask";
import { useRemoveObject } from "../inpaint/useRemoveObject";
import { fit, pan, toImage, zoomAt, type View } from "../inpaint/view";
import { ERROR_KEYS } from "./AiWorkbench";
import { Cat } from "./Cat";
import { DropZone } from "./DropZone";
import { Privacy } from "./Privacy";

const TOOLS = ["lasso", "brush", "erase"] as const;
type Tool = (typeof TOOLS)[number];
const TOOL_KEYS: Record<Tool, Key> = { lasso: "obj.lasso", brush: "obj.brush", erase: "obj.erase" };
const TOOL_ICONS = { lasso: Lasso, brush: Brush, erase: Eraser };
const ZOOM_STEP = 1.5;

/** Paints the selection the way mask.ts reads it: lassos filled, brush and eraser as round lines. */
function paintStrokes(ctx: CanvasRenderingContext2D, strokes: readonly Stroke[]): void {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = ctx.strokeStyle = "#ff2d2d";
  ctx.lineCap = ctx.lineJoin = "round";
  for (const s of strokes) {
    const [first, ...rest] = s.points;
    if (!first) continue;
    ctx.globalCompositeOperation = s.tool === "erase" ? "destination-out" : "source-over";
    ctx.beginPath();
    ctx.moveTo(first[0], first[1]);
    for (const [x, y] of rest) ctx.lineTo(x, y);
    if (s.tool === "lasso") {
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.lineWidth = Math.max(1.5, s.size);
      if (!rest.length) ctx.lineTo(first[0] + 0.01, first[1]);
      ctx.stroke();
    }
  }
  ctx.globalCompositeOperation = "source-over";
}

export function RemoveObjectWorkbench({ t }: { t: Translate }) {
  const { picture, rev, pending, busy, error, soft, removed, open, confirm, dismiss, change, addStroke, remove, cancel, download } = useRemoveObject();
  const toast = useToast();
  const [tool, setTool] = useState<Tool>("lasso");
  const [size, setSize] = useState(40);
  const [view, setView] = useState<View>({ scale: 1, tx: 0, ty: 0 });
  const [original, setOriginal] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const toolRef = useRef({ tool, size });
  toolRef.current = { tool, size };
  const busyRef = useRef(false);
  busyRef.current = busy !== null;
  const fitScale = useRef(1);
  const space = useRef(false);
  const panning = useRef<{ id: number; x: number; y: number } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  gesture.current ??= new Gesture(
    () => toolRef.current,
    (x, y) => toImage(viewRef.current, x, y),
    (p) => setView((v) => zoomAt(pan(v, p.dx, p.dy), p.x, p.y, p.factor, fitScale.current)),
    () => !busyRef.current,
  );
  const session = picture?.session ?? null;

  const fitView = useCallback(() => {
    if (!session || !box.current) return;
    const v = fit(session.width, session.height, box.current.clientWidth, box.current.clientHeight);
    fitScale.current = Math.min(v.scale, 1);
    setView(v);
  }, [session]);
  useEffect(fitView, [fitView]);

  useEffect(() => {
    const c = image.current;
    if (!c || !picture || !session) return;
    c.getContext("2d")!.putImageData(new ImageData((original ? picture.original : session.rgba) as Uint8ClampedArray<ArrayBuffer>, session.width, session.height), 0, 0);
  }, [picture, session, rev, original]);

  const redraw = useCallback(() => {
    const ctx = overlay.current?.getContext("2d");
    if (!ctx || !session) return;
    const live = gesture.current!.current;
    paintStrokes(ctx, live ? [...session.strokes, live] : session.strokes);
  }, [session]);
  useEffect(redraw, [redraw, rev]);

  const zoomBy = (factor: number) => {
    const el = box.current!;
    setView((v) => zoomAt(v, el.clientWidth / 2, el.clientHeight / 2, factor, fitScale.current));
  };

  // Ctrl+wheel zooms the picture, not the page (the listener must not be passive)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setView((v) => zoomAt(v, e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY / 300), fitScale.current));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [session]);

  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && e.target.closest("input, select, textarea, button, [role=tab]") !== null;
    const down = (e: KeyboardEvent) => {
      if (pending !== null) return; // the question about another picture has the keyboard
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        change((s) => (e.shiftKey ? s.redo() : s.undo()));
      } else if (e.code === "Space" && !typing(e)) {
        e.preventDefault();
        space.current = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") space.current = false;
    };
    // a window switch can swallow the key release
    const blur = () => {
      space.current = false;
    };
    window.addEventListener("blur", blur);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [change, pending]);

  const local = (e: ReactPointerEvent): [number, number] => {
    const r = box.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const onDown = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = local(e);
    if (space.current) panning.current = { id: e.pointerId, x, y };
    else {
      gesture.current!.down(e.pointerId, x, y);
      redraw();
    }
  };
  const onMove = (e: ReactPointerEvent) => {
    const [x, y] = local(e);
    const p = panning.current;
    if (p?.id === e.pointerId) {
      setView((v) => pan(v, x - p.x, y - p.y));
      panning.current = { id: p.id, x, y };
      return;
    }
    gesture.current!.move(e.pointerId, x, y);
    redraw();
  };
  const onUp = (e: ReactPointerEvent) => {
    if (panning.current?.id === e.pointerId) panning.current = null;
    const stroke = gesture.current!.up(e.pointerId);
    if (stroke) addStroke(stroke);
    redraw();
  };
  const onCancel = () => {
    gesture.current!.cancel();
    panning.current = null;
    redraw();
  };

  const onFiles = (files: File[]) => {
    if (files.length > 1) toast.show(t("obj.oneOnly"));
    if (files[0]) open(files[0]);
  };
  const percent = busy?.phase === "run" ? Math.round((busy.done / busy.count) * 100) : 0;
  const busyText = !busy
    ? ""
    : busy.phase === "waiting"
      ? t("row.queued")
      : busy.phase === "run"
      ? t("obj.removing", { i: busy.done, n: busy.count })
      : busy.cached
        ? t("ai.loadingSaved")
        : t("ai.downloading", { loaded: fmtBytes(busy.loaded), total: fmtBytes(busy.total) });
  // strokes that only erase select nothing
  const selected = session?.strokes.some((s) => s.tool !== "erase") ?? false;

  return (
    <>
      <div className="side">
        <DropZone t={t} onFiles={onFiles} />
        <Privacy t={t} />
        <section className="options options--ai card" aria-label={t("mode.removeObject")}>
          <p className="insp__note">{t("obj.hint")}</p>
          <p className="insp__note">{t("obj.limits")}</p>
          <p className="insp__note">{t("ai.local")}</p>
          <p className="insp__note">{t("ai.firstUse", { size: fmtBytes(INPAINT_MODEL.bytes), license: INPAINT_MODEL.license })}</p>
        </section>
      </div>
      <div className="results">
        {error && (
          <p className="alert" role="alert">
            <AlertCircle size={16} aria-hidden="true" /> {t(ERROR_KEYS[error] ?? "err.ai_failed")}
          </p>
        )}
        {!picture || !session ? (
          <section className="empty" aria-labelledby="obj-empty">
            <Cat />
            <h2 id="obj-empty" className="empty__title">
              {t("obj.empty")}
            </h2>
            <p className="insp__note">{t("ai.emptyHint")}</p>
          </section>
        ) : (
          <section className="obj card" aria-label={picture.name}>
            <div className="obj__bar">
              <div className="obj__group" role="group" aria-label={t("obj.tools")}>
                {TOOLS.map((id) => {
                  const Icon = TOOL_ICONS[id];
                  return (
                    <IconButton key={id} label={t(TOOL_KEYS[id])} aria-pressed={tool === id} accent={tool === id} onClick={() => setTool(id)}>
                      <Icon size={20} aria-hidden="true" />
                    </IconButton>
                  );
                })}
              </div>
              <Slider label={t("obj.size")} value={size} min={5} max={200} step={1} defaultValue={40} onChange={setSize} />
              <div className="obj__group">
                <IconButton label={t("editor.undo")} disabled={!!busy || !session.canUndo} onClick={() => change((s) => s.undo())}>
                  <Undo2 size={20} aria-hidden="true" />
                </IconButton>
                <IconButton label={t("editor.redo")} disabled={!!busy || !session.canRedo} onClick={() => change((s) => s.redo())}>
                  <Redo2 size={20} aria-hidden="true" />
                </IconButton>
                <IconButton label={t("obj.zoomOut")} onClick={() => zoomBy(1 / ZOOM_STEP)}>
                  <ZoomOut size={20} aria-hidden="true" />
                </IconButton>
                <IconButton label={t("obj.zoomIn")} onClick={() => zoomBy(ZOOM_STEP)}>
                  <ZoomIn size={20} aria-hidden="true" />
                </IconButton>
                <IconButton label={t("obj.fit")} onClick={fitView}>
                  <Maximize size={20} aria-hidden="true" />
                </IconButton>
                <span className="mono">{Math.round(view.scale * 100)}%</span>
              </div>
            </div>
            <div ref={box} className="obj__stage" data-busy={!!busy} onPointerEnter={(e) => {
              // over the picture Space pans, so a toolbar button must not keep the focus it got from a click
              const focused = document.activeElement;
              if (e.pointerType === "mouse" && focused instanceof HTMLButtonElement) focused.blur();
            }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}>
              <div className="obj__layers" style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`, width: session.width, height: session.height }}>
                <canvas ref={image} data-testid="picture" role="img" aria-label={t("obj.canvas")} width={session.width} height={session.height} />
                <canvas ref={overlay} className="obj__selection" hidden={original} aria-hidden="true" width={session.width} height={session.height} />
              </div>
            </div>
            {busy && (
              <div className="ai__progress">
                <progress max={busy.phase === "run" ? 100 : busy.phase === "download" ? busy.total : undefined} value={busy.phase === "run" ? percent : busy.phase === "download" ? busy.loaded : undefined} aria-label={busyText} />
                <span className="mono">{busyText}</span>
              </div>
            )}
            {soft && (
              <p className="alert" role="alert">
                <AlertCircle size={16} aria-hidden="true" /> {t("obj.soft")}
              </p>
            )}
            <p className="sr-only" role="status">
              {removed ? t("obj.done") : busyText}
            </p>
            <div className="ai__actions">
              <Button variant="primary" disabled={!!busy || !selected} onClick={() => void remove()}>
                <Eraser size={18} aria-hidden="true" />
                <span>{t(soft ? "obj.anyway" : "obj.remove")}</span>
              </Button>
              {busy && <Button onClick={cancel}>{t("ai.cancel")}</Button>}
              <Button disabled={!!busy || !session.strokes.length} onClick={() => change((s) => s.clearSelection())}>
                {t("obj.clear")}
              </Button>
              <Button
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
              <Button disabled={!!busy} onClick={() => void download()}>
                <Download size={18} aria-hidden="true" />
                <span>{t("obj.download")}</span>
              </Button>
            </div>
          </section>
        )}
        <Sheet open={pending !== null} onClose={dismiss} title={t("obj.replaceTitle")} closeLabel={t("insp.close")} className="sheet--ask">
          <p>{t("obj.replaceBody")}</p>
          <div className="ai__actions">
            <Button variant="primary" onClick={dismiss}>
              {t("obj.keep")}
            </Button>
            <Button onClick={confirm}>{t("obj.replace")}</Button>
          </div>
        </Sheet>
      </div>
    </>
  );
}
