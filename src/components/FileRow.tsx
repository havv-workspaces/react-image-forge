import { AlertCircle, ArrowRight, CheckCircle2, Columns2, Copy, Download, Eraser, FileSearch, Info, Maximize2, ShieldOff, SlidersHorizontal, X } from "lucide-react";
import { Button, Chip, IconButton, Menu } from "@workspaces/shared";
import { memo } from "react";
import { comparable } from "../compare";
import { fmtBytes, pctChange } from "../format";
import { formatLabel, WRITABLE_FORMATS } from "../formats";
import { timeoutFor } from "../forge/timeouts";
import { DECODABLE } from "../thumb";
import { errorMessage, noticeMessage, type Translate } from "../i18n";
import type { Row } from "../state";
import type { AiMode } from "./AiSheet";
import { Thumb } from "./Thumb";

interface Props {
  row: Row;
  t: Translate;
  onTarget: (id: string, target: string) => void;
  onRemove: (id: string) => void;
  onDownload: (id: string) => void;
  onInspect: (id: string) => void;
  onStrip: (id: string) => void;
  onCompare: (id: string) => void;
  onEdit: (id: string) => void;
  onAi: (id: string, mode: AiMode) => void;
  /** Name of an earlier file this one looks like. */
  duplicate?: string;
}

function Status({ row, t }: { row: Row; t: Translate }) {
  const r = row.result;
  if (row.status === "working") {
    return (
      <div className="status status--working">
        <span className="bar" aria-hidden="true" />
        <span>{t("row.working")}</span>
      </div>
    );
  }
  if (row.status === "queued") return <div className="status status--queued">{t("row.queued")}</div>;
  if (r?.ok) {
    const pct = pctChange(row.file.size, r.bytes.byteLength);
    return (
      <div className="status status--done">
        <CheckCircle2 size={18} aria-hidden="true" />
        <span>
          {t("row.done")}{" "}
          <span className="mono sizes">
            {fmtBytes(row.file.size)} → {fmtBytes(r.bytes.byteLength)}
          </span>{" "}
          <span className="mono pct" data-dir={pct < 0 ? "down" : pct > 0 ? "up" : "same"}>
            {pct === 0 ? t("row.same") : `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`}
          </span>
        </span>
      </div>
    );
  }
  if (r && !r.ok) {
    return (
      <div className="status status--error">
        <AlertCircle size={18} aria-hidden="true" />
        <span>{errorMessage(t, r.code, { target: row.target, src: row.src, timeoutMs: timeoutFor({ target: row.target, quality: 0 }, row.file.size) })}</span>
      </div>
    );
  }
  return null;
}

function FileRowImpl({ row, t, onTarget, onRemove, onDownload, onInspect, onStrip, onCompare, onEdit, onAi, duplicate }: Props) {
  const r = row.result;
  const done = row.status === "done" && r?.ok;
  const locked = row.status === "working" || (r?.ok === false && r.code === "too_large");
  const notice = r?.ok && r.notice ? noticeMessage(t, r.notice) : null;
  const editable = row.status !== "working" && row.src !== undefined && DECODABLE.has(row.src) && !(r?.ok === false && r.code === "too_large");
  const detailable = row.src === "jpeg" || row.src === "png" || row.src === "webp";
  return (
    <li className="row card" data-status={row.status} aria-busy={row.status === "working"}>
      <div className="row__file">
        <Thumb file={row.file} src={row.src} />
        <div className="row__text">
          <span className="row__name">
            {row.file.name}
            {row.recipe && <Chip>{t("row.edited")}</Chip>}
          </span>
          <span className="row__meta mono">
            {row.src ? formatLabel(row.src) : "?"} · {fmtBytes(row.file.size)}
          </span>
        </div>
      </div>

      <div className="row__convert">
        <ArrowRight size={16} className="row__arrow" aria-hidden="true" />
        <select
          className="control control--sm"
          aria-label={t("row.target", { name: row.file.name })}
          value={row.target}
          disabled={locked}
          onChange={(e) => onTarget(row.id, e.target.value)}
        >
          {WRITABLE_FORMATS.map((f) => (
            <option key={f} value={f}>
              {formatLabel(f)}
            </option>
          ))}
        </select>
      </div>

      <div className="row__state">
        <Status row={row} t={t} />
        {duplicate && (
          <p className="notice notice--dup">
            <Copy size={16} aria-hidden="true" />
            <span>{t("row.duplicate", { name: duplicate })}</span>
          </p>
        )}
        {notice && (
          <p className="notice">
            <Info size={16} aria-hidden="true" />
            <span>{notice}</span>
          </p>
        )}
      </div>

      <div className="row__actions">
        {done && row.outName && (
          <Button variant="primary" className="btn--dl" aria-label={t("row.download", { name: row.outName })} title={t("row.download", { name: row.outName })} onClick={() => onDownload(row.id)}>
            <Download size={20} aria-hidden="true" />
            <span aria-hidden="true">{t("row.downloadShort")}</span>
          </Button>
        )}
        <Menu
          label={t("row.more", { name: row.file.name })}
          items={[
            { id: "inspect", label: t("menu.inspect"), icon: <FileSearch size={18} aria-hidden="true" />, disabled: !detailable, onSelect: () => onInspect(row.id) },
            { id: "edit", label: t("menu.edit"), icon: <SlidersHorizontal size={18} aria-hidden="true" />, disabled: !editable, onSelect: () => onEdit(row.id) },
            { id: "removeBg", label: t("menu.removeBg"), icon: <Eraser size={18} aria-hidden="true" />, disabled: !editable, onSelect: () => onAi(row.id, "removeBg") },
            { id: "upscale", label: t("menu.upscale"), icon: <Maximize2 size={18} aria-hidden="true" />, disabled: !editable, onSelect: () => onAi(row.id, "upscale") },
            { id: "compare", label: t("menu.compare"), icon: <Columns2 size={18} aria-hidden="true" />, disabled: !comparable(row), onSelect: () => onCompare(row.id) },
            { id: "strip", label: t("menu.strip"), icon: <ShieldOff size={18} aria-hidden="true" />, disabled: !detailable, onSelect: () => onStrip(row.id) },
          ]}
        />
        <IconButton data-remove={row.id} label={t("row.remove", { name: row.file.name })} onClick={() => onRemove(row.id)}>
          <X size={20} aria-hidden="true" />
        </IconButton>
      </div>
    </li>
  );
}

export const FileRow = memo(FileRowImpl);
