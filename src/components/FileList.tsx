import { Button } from "@workspaces/shared";
import { Archive, Trash2 } from "lucide-react";
import type { Translate } from "../i18n";
import type { Row } from "../state";
import type { AiMode } from "./AiSheet";
import { FileRow } from "./FileRow";

interface Props {
  t: Translate;
  rows: Row[];
  zipping: boolean;
  zipError: string | null;
  onTarget: (id: string, target: string) => void;
  onRemove: (id: string) => void;
  onDownload: (id: string) => void;
  onInspect: (id: string) => void;
  onStrip: (id: string) => void;
  onCompare: (id: string) => void;
  onEdit: (id: string) => void;
  onAi: (id: string, mode: AiMode) => void;
  duplicates: Readonly<Record<string, string>>;
  onZip: () => void;
  onClear: () => void;
}

export function FileList({ t, rows, zipping, zipError, onTarget, onRemove, onDownload, onInspect, onStrip, onCompare, onEdit, onAi, duplicates, onZip, onClear }: Props) {
  if (rows.length === 0) return null;
  const doneCount = rows.filter((r) => r.status === "done").length;
  return (
    <section className="list" aria-labelledby="list-title">
      <div className="list__head">
        <h2 id="list-title" className="list__title">
          {t("list.title")} <span className="list__count mono">{t("list.count", { n: rows.length })}</span>
        </h2>
        <div className="list__actions">
          {doneCount >= 2 && (
            <Button variant="primary" disabled={zipping} onClick={onZip}>
              <Archive size={18} aria-hidden="true" />
              {zipping ? t("list.zipping") : t("list.downloadAll")}
            </Button>
          )}
          <Button onClick={onClear}>
            <Trash2 size={18} aria-hidden="true" />
            {t("list.clear")}
          </Button>
        </div>
      </div>
      {zipError && (
        <p className="alert" role="alert">
          {zipError}
        </p>
      )}
      <ul className="rows">
        {rows.map((row) => (
          <FileRow key={row.id} row={row} t={t} onTarget={onTarget} onRemove={onRemove} onDownload={onDownload} onInspect={onInspect} onStrip={onStrip} onCompare={onCompare} onEdit={onEdit} onAi={onAi} duplicate={duplicates[row.id]} />
        ))}
      </ul>
    </section>
  );
}
