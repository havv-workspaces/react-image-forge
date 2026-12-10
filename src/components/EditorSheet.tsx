import { Button, CompareSlider, IconButton, Sheet, Slider } from "@workspaces/shared";
import { FlipHorizontal2, FlipVertical2, Redo2, RotateCcw, RotateCw, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { buildRecipe, controlsFromRecipe, defaultControls, MAX_CROP, type Controls } from "../editor/model";
import { createPreview, PREVIEW_LONG_SIDE, type Preview, type PreviewMode } from "../editor/preview";
import { sha256Hex } from "../editor/hash";
import { History } from "../editor/history";
import type { Recipe } from "../editor/recipe";
import type { RecipeStore } from "../editor/store";
import { loadPreviewWasm } from "../editor/wasm";
import type { Translate } from "../i18n";
import type { Row } from "../state";
import { CurveEditor } from "./CurveEditor";

interface Props {
  t: Translate;
  row: Row | null;
  store: RecipeStore;
  onClose: () => void;
  onDone: (id: string, recipe: Recipe) => void;
}

interface Loaded {
  hash: string;
  w: number;
  h: number;
  pw: number;
  ph: number;
  mode: PreviewMode;
}

const fmt = (v: number) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2));
const pct = (v: number) => `${v}%`;

async function blobOf(width: number, height: number, draw: (ctx: OffscreenCanvasRenderingContext2D) => void): Promise<Blob> {
  const c = new OffscreenCanvas(width, height);
  const ctx = c.getContext("2d")!;
  draw(ctx);
  return c.convertToBlob({ type: "image/png" });
}

/** Non-destructive editor: live preview (GPU, else CPU), grouped controls; Done saves the recipe on this device. */
export function EditorSheet({ t, row, store, onClose, onDone }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<Preview | null>(null);
  const small = useRef<ImageBitmap | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [c, setC] = useState<Controls>(defaultControls);
  const cRef = useRef<Controls>(c);
  const hist = useRef(new History<Controls>(defaultControls()));
  const [compare, setCompare] = useState<{ before: string; after: string } | null>(null);
  const file = row?.file;
  const id = row?.id;

  // open: decode the picture, scale it for the preview, restore the saved recipe, start the preview
  useEffect(() => {
    if (!file || !id) return;
    let alive = true;
    setLoaded(null);
    setFailed(false);
    setCompare(null);
    cRef.current = defaultControls();
    hist.current.reset(cRef.current);
    setC(cRef.current);
    const savedInRow = row?.recipe;
    void (async () => {
      let opened: ImageBitmap | undefined;
      try {
        const hash = await sha256Hex(file);
        const saved = savedInRow ?? (await store.load(hash));
        const opts = { premultiplyAlpha: "none", colorSpaceConversion: "none" } as const;
        const full = await createImageBitmap(file, opts);
        opened = full;
        const scale = Math.min(1, PREVIEW_LONG_SIDE / Math.max(full.width, full.height));
        const pw = Math.max(1, Math.round(full.width * scale));
        const ph = Math.max(1, Math.round(full.height * scale));
        const { width: w, height: h } = full;
        const bmp = scale < 1 ? await createImageBitmap(full, { ...opts, resizeWidth: pw, resizeHeight: ph, resizeQuality: "high" }) : full;
        if (bmp !== full) full.close();
        opened = bmp;
        const wasm = await loadPreviewWasm();
        if (!alive || !host.current) {
          bmp.close();
          return;
        }
        const p = await createPreview(host.current, bmp, wasm);
        if (!alive) {
          p.dispose();
          bmp.close();
          return;
        }
        small.current = bmp;
        preview.current = p;
        p.onModeChange((mode) => setLoaded((l) => (l ? { ...l, mode } : l)));
        cRef.current = saved ? controlsFromRecipe(saved, w, h) : defaultControls();
        hist.current.reset(cRef.current); // what was saved is the starting point: nothing to undo yet
        setC(cRef.current);
        setLoaded({ hash, w, h, pw: bmp.width, ph: bmp.height, mode: p.mode });
      } catch {
        // whatever was decoded before the failure is released (a retry must not pile up bitmaps)
        if (opened && opened !== small.current) opened.close();
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
      preview.current?.dispose();
      preview.current = null;
      small.current?.close();
      small.current = null;
    };
    // the row's recipe is only the starting point: re-running on its change would throw away unsaved edits
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, file, store]);

  // draw: one render per animation frame at most
  useEffect(() => {
    if (!loaded || !preview.current) return;
    const frame = requestAnimationFrame(() => preview.current?.render(buildRecipe(c, loaded.pw, loaded.ph)));
    return () => cancelAnimationFrame(frame);
  }, [c, loaded]);

  // blob URLs of the comparison are revoked when it ends or the editor closes
  useEffect(
    () => () => {
      if (compare) {
        URL.revokeObjectURL(compare.before);
        URL.revokeObjectURL(compare.after);
      }
    },
    [compare],
  );

  /** A change made through control `key`; quick changes of one control (a drag) are one undo step. */
  const patch = useCallback((p: Partial<Controls>, key: string) => {
    const next = { ...cRef.current, ...p };
    hist.current.record(next, key);
    cRef.current = next;
    setC(next);
  }, []);
  const stepKey = () => `step${Math.random()}`; // buttons never merge into one another
  const turn = (d: 90 | 270) => patch({ rotate: ((c.rotate + d) % 360) as Controls["rotate"] }, stepKey());
  const undo = () => {
    cRef.current = hist.current.undo();
    setC(cRef.current);
  };
  const redo = () => {
    cRef.current = hist.current.redo();
    setC(cRef.current);
  };
  // Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z or Ctrl+Y redoes, wherever the focus is inside the editor
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) undo();
    else if ((k === "z" && e.shiftKey) || k === "y") redo();
    else return;
    e.preventDefault();
  };

  const toggleCompare = async () => {
    if (compare) {
      setCompare(null);
      return;
    }
    if (!preview.current || !small.current || !loaded) return;
    const px = await preview.current.readPixels();
    const src = small.current;
    const [before, after] = await Promise.all([
      blobOf(src.width, src.height, (ctx) => ctx.drawImage(src, 0, 0)),
      blobOf(px.width, px.height, (ctx) => ctx.putImageData(new ImageData(new Uint8ClampedArray(px.data.buffer as ArrayBuffer, px.data.byteOffset, px.data.byteLength), px.width, px.height), 0, 0)),
    ]);
    setCompare({ before: URL.createObjectURL(before), after: URL.createObjectURL(after) });
  };

  const done = async () => {
    if (!row || !loaded) return;
    const recipe = buildRecipe(c, loaded.w, loaded.h);
    await store.save(loaded.hash, recipe);
    onDone(row.id, recipe);
    onClose();
  };

  const hint = t("editor.resetHint");
  const slider = (key: "exposure" | "contrast" | "saturation" | "temperature", min: number, max: number, step: number, label: string) => (
    <Slider label={label} value={c[key]} min={min} max={max} step={step} defaultValue={0} format={fmt} resetHint={hint} onChange={(v) => patch({ [key]: v }, key)} />
  );
  // opposite margins share 90 %, so the crop can never close up
  const opposite = { cropL: c.cropR, cropR: c.cropL, cropT: c.cropB, cropB: c.cropT } as const;
  const crop = (key: "cropL" | "cropT" | "cropR" | "cropB", label: string) => (
    <Slider label={label} value={c[key]} min={0} max={MAX_CROP - opposite[key]} step={1} defaultValue={0} format={pct} resetHint={hint} onChange={(v) => patch({ [key]: v }, key)} />
  );

  return (
    <Sheet open={row !== null} onClose={onClose} title={t("editor.title")} closeLabel={t("editor.close")} className="editor">
      {row && <p className="insp__name">{row.file.name}</p>}
      {failed && <p role="alert">{t("editor.failed")}</p>}
      {!failed && !loaded && <p role="status">{t("editor.loading")}</p>}
      <div className="editor__layout" hidden={!loaded} onKeyDown={onKeyDown}>
        <div className="editor__stage">
          <div ref={host} className="editor__host" hidden={compare !== null} />
          {compare && <CompareSlider before={compare.before} after={compare.after} beforeLabel={t("editor.original")} afterLabel={t("editor.edited")} label={t("compare.slider")} />}
          {loaded && <p className="editor__mode mono">{loaded.mode === "gpu" ? t("editor.modeGpu") : t("editor.modeCpu")}</p>}
        </div>
        <div className="editor__panel">
          <div className="editor__actions">
            <IconButton label={t("editor.undo")} disabled={!hist.current.canUndo} onClick={undo}>
              <Undo2 size={20} aria-hidden="true" />
            </IconButton>
            <IconButton label={t("editor.redo")} disabled={!hist.current.canRedo} onClick={redo}>
              <Redo2 size={20} aria-hidden="true" />
            </IconButton>
            <Button onClick={() => patch(defaultControls(), stepKey())}>{t("editor.reset")}</Button>
            <Button aria-pressed={compare !== null} onClick={() => void toggleCompare()}>
              {compare ? t("editor.compareBack") : t("editor.compare")}
            </Button>
            <Button variant="primary" onClick={() => void done()}>
              {t("editor.done")}
            </Button>
          </div>
          <fieldset className="editor__group">
            <legend>{t("editor.g.crop")}</legend>
            <div className="editor__tools">
              <IconButton label={t("editor.rotateLeft")} onClick={() => turn(270)}>
                <RotateCcw size={20} aria-hidden="true" />
              </IconButton>
              <IconButton label={t("editor.rotateRight")} onClick={() => turn(90)}>
                <RotateCw size={20} aria-hidden="true" />
              </IconButton>
              <IconButton label={t("editor.flipH")} aria-pressed={c.flipH} onClick={() => patch({ flipH: !c.flipH }, stepKey())}>
                <FlipHorizontal2 size={20} aria-hidden="true" />
              </IconButton>
              <IconButton label={t("editor.flipV")} aria-pressed={c.flipV} onClick={() => patch({ flipV: !c.flipV }, stepKey())}>
                <FlipVertical2 size={20} aria-hidden="true" />
              </IconButton>
            </div>
            {crop("cropL", t("editor.cropL"))}
            {crop("cropT", t("editor.cropT"))}
            {crop("cropR", t("editor.cropR"))}
            {crop("cropB", t("editor.cropB"))}
          </fieldset>
          <fieldset className="editor__group">
            <legend>{t("editor.g.light")}</legend>
            {slider("exposure", -3, 3, 0.05, t("editor.exposure"))}
            {slider("contrast", -1, 1, 0.01, t("editor.contrast"))}
          </fieldset>
          <fieldset className="editor__group">
            <legend>{t("editor.g.color")}</legend>
            {slider("saturation", -1, 1, 0.01, t("editor.saturation"))}
            {slider("temperature", -1, 1, 0.01, t("editor.temperature"))}
          </fieldset>
          <fieldset className="editor__group">
            <legend>{t("editor.g.curve")}</legend>
            <CurveEditor values={c.curve} onChange={(curve) => patch({ curve }, "curve")} label={t("editor.curve")} pointLabel={(n, total) => t("editor.curvePoint", { n, total })} />
          </fieldset>
          <p className="insp__note">{t("editor.note")}</p>
        </div>
      </div>
    </Sheet>
  );
}
