import { CompareSlider, Sheet } from "@workspaces/shared";
import { useEffect, useState } from "react";
import type { Translate } from "../i18n";
import type { Row } from "../state";

interface Props {
  t: Translate;
  row: Row | null;
  onClose: () => void;
}

interface Urls {
  row: Row;
  before: string;
  after: string;
}

/** Original next to the converted file, both shown from local object URLs that are revoked on close. */
export function CompareSheet({ t, row, onClose }: Props) {
  const [urls, setUrls] = useState<Urls | null>(null);
  const result = row?.result;

  useEffect(() => {
    if (!row || !result?.ok) return;
    const before = URL.createObjectURL(row.file);
    const after = URL.createObjectURL(new Blob([result.bytes], { type: result.mime }));
    setUrls({ row, before, after });
    return () => {
      URL.revokeObjectURL(before);
      URL.revokeObjectURL(after);
      setUrls(null);
    };
  }, [row, result]);

  return (
    <Sheet open={row !== null} onClose={onClose} title={t("compare.title")} closeLabel={t("compare.close")}>
      {row && <p className="insp__name">{row.file.name}</p>}
      {row && urls?.row === row && (
        <CompareSlider before={urls.before} after={urls.after} beforeLabel={t("compare.before")} afterLabel={t("compare.after")} label={t("compare.slider")} />
      )}
    </Sheet>
  );
}
