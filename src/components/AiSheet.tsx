import { Button, Sheet } from "@workspaces/shared";
import { Cpu, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { prefetchModel, removeBackgroundOf, upscaleOf } from "../ai/api";
import { BACKGROUND_MODELS, UPSCALE_MODEL } from "../ai/models";
import { aiFileName, upscaleAllowed, type AiKind } from "../ai/names";
import { fmtBytes } from "../format";
import type { Key, Translate } from "../i18n";
import type { Row } from "../state";

export type AiMode = "removeBg" | "upscale";

interface Props {
  t: Translate;
  /** The row the job is for, or null when the sheet is closed. */
  row: Row | null;
  mode: AiMode;
  onClose: () => void;
  /** The finished picture (a PNG), already named; the page adds it to the list. */
  onResult: (file: File) => void;
}

type Phase =
  | { name: "idle" }
  | { name: "download"; loaded: number; total: number }
  | { name: "run"; fraction: number }
  | { name: "failed"; code: string };

const ERROR_KEYS: Record<string, Key> = {
  ai_failed: "err.ai_failed",
  ai_too_large: "err.ai_too_large",
  model_unavailable: "err.model_unavailable",
  // the build/preview hint is for developers only: a deployed site shows the plain message
  ai_assets_missing: import.meta.env.DEV ? "err.ai_assets_missing_dev" : "err.ai_assets_missing",
  model_corrupt: "err.model_corrupt",
  too_large: "err.too_large",
  too_many_pixels: "err.too_many_pixels",
  corrupt: "err.corrupt",
  worker_timeout: "err.worker_timeout",
  worker_crashed: "err.worker_crashed",
};

/** Background removal and upscaling: what runs, what is downloaded the first time, progress, and cancel. */
export function AiSheet({ t, row, mode, onClose, onResult }: Props) {
  const [factor, setFactor] = useState<2 | 4>(2);
  const [phase, setPhase] = useState<Phase>({ name: "idle" });
  const [gpu, setGpu] = useState<boolean | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null | undefined>(undefined); // undefined: reading
  const abort = useRef<AbortController | null>(null);
  const file = row?.file;

  // the picture's size decides whether an enlargement is allowed; it is read here, never uploaded
  useEffect(() => {
    // a different picture (or none: the row was removed) ends a job that is still running for the old one
    abort.current?.abort();
    abort.current = null;
    setPhase({ name: "idle" });
    setGpu(null);
    setSize(undefined);
    if (!file || mode !== "upscale") return;
    let alive = true;
    createImageBitmap(file)
      .then((bmp) => {
        if (alive) setSize({ w: bmp.width, h: bmp.height });
        bmp.close();
      })
      .catch(() => alive && setSize(null));
    return () => {
      alive = false;
    };
  }, [file, mode]);

  // closing the sheet (or leaving the page) cancels a running job
  useEffect(() => () => abort.current?.abort(), []);

  const busy = phase.name === "download" || phase.name === "run";
  const nothingRunning = () => abort.current === null; // a ref, not state: two quick clicks cannot both pass
  const model = mode === "removeBg" ? BACKGROUND_MODELS.quality : UPSCALE_MODEL;
  const allowed = mode === "removeBg" || (size !== undefined && upscaleAllowed(size?.w, size?.h, factor));

  async function start() {
    if (!file || !nothingRunning()) return;
    const ctl = new AbortController();
    abort.current = ctl;
    const finish = () => {
      if (abort.current === ctl) abort.current = null;
    };
    setPhase({ name: "download", loaded: 0, total: model.bytes });
    const opts = {
      signal: ctl.signal,
      onProgress: (p: { phase: "download"; loaded: number; total: number } | { phase: "run"; fraction: number }) =>
        !ctl.signal.aborted && // a late event of a cancelled job must not bring the progress bar back
        setPhase(p.phase === "download" ? { name: "download", loaded: p.loaded, total: p.total } : { name: "run", fraction: p.fraction }),
    };
    // the model is fetched and checked first: its progress is shown, and whether it runs on the GPU is known
    const warm = await prefetchModel(model.id, opts);
    if (ctl.signal.aborted) return;
    if (!warm.ok) {
      finish();
      return setPhase({ name: "failed", code: warm.code });
    }
    setGpu(warm.value.mode === "gpu");
    setPhase({ name: "run", fraction: 0 });
    const kind: AiKind = mode === "removeBg" ? "removeBg" : factor === 2 ? "upscale2" : "upscale4";
    const r = mode === "removeBg" ? await removeBackgroundOf(file, opts) : await upscaleOf(file, factor, opts);
    if (ctl.signal.aborted) return;
    if (!r.ok) {
      finish();
      return setPhase({ name: "failed", code: r.code });
    }
    finish();
    setPhase({ name: "idle" });
    onResult(new File([r.value.png as BlobPart], aiFileName(file.name, kind), { type: "image/png" }));
    onClose();
  }

  function close() {
    abort.current?.abort();
    abort.current = null;
    setPhase({ name: "idle" });
    onClose();
  }

  const percent = phase.name === "run" ? Math.round(phase.fraction * 100) : 0;
  return (
    <Sheet open={row !== null} onClose={close} title={t(mode === "removeBg" ? "ai.titleRemoveBg" : "ai.titleUpscale")} closeLabel={t("ai.close")}>
      {row && <p className="insp__name">{row.file.name}</p>}
      <p className="insp__note">{t("ai.local")}</p>
      <p className="insp__note">{t("ai.firstUse", { size: fmtBytes(model.bytes), license: model.license })}</p>

      {mode === "upscale" && (
        <div className="ai__factor" role="group" aria-label={t("ai.factor")}>
          {([2, 4] as const).map((f) => (
            <label key={f} className="ai__choice">
              <input type="radio" name="ai-factor" checked={factor === f} disabled={busy} onChange={() => setFactor(f)} />
              <span>{f}x</span>
            </label>
          ))}
        </div>
      )}
      {mode === "upscale" && size === null && <p className="insp__note">{t("ai.sizeUnknown")}</p>}
      {mode === "upscale" && size !== undefined && !allowed && (
        <p className="alert" role="alert">
          {t("ai.tooLarge")}
        </p>
      )}

      {phase.name === "download" && (
        <div className="ai__progress">
          <progress max={phase.total} value={phase.loaded} aria-label={t("ai.downloading", { loaded: fmtBytes(phase.loaded), total: fmtBytes(phase.total) })} />
          <span className="mono">{t("ai.downloading", { loaded: fmtBytes(phase.loaded), total: fmtBytes(phase.total) })}</span>
        </div>
      )}
      {phase.name === "run" && (
        <div className="ai__progress">
          <progress max={100} value={percent} aria-label={t("ai.working", { percent })} />
          <span className="mono">{t("ai.working", { percent })}</span>
        </div>
      )}
      {gpu !== null && (
        <p className="ai__mode" data-mode={gpu ? "gpu" : "cpu"}>
          {gpu ? <Zap size={16} aria-hidden="true" /> : <Cpu size={16} aria-hidden="true" />}
          <span>{t(gpu ? "ai.modeGpu" : "ai.modeCpu")}</span>
        </p>
      )}
      {phase.name === "failed" && (
        <p className="alert" role="alert">
          {t(ERROR_KEYS[phase.code] ?? "err.ai_failed")}
        </p>
      )}

      <div className="ai__actions">
        {busy ? (
          <Button onClick={close}>{t("ai.cancel")}</Button>
        ) : (
          <Button variant="primary" disabled={!allowed || row === null} onClick={() => void start()}>
            {t("ai.start")}
          </Button>
        )}
      </div>
    </Sheet>
  );
}
