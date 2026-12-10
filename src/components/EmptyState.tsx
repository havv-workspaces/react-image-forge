import { Chip } from "@workspaces/shared";
import { formatLabel, WRITABLE_FORMATS } from "../formats";
import type { Translate } from "../i18n";

export function EmptyState({ t }: { t: Translate }) {
  return (
    <section className="empty" aria-labelledby="empty-title">
      <h2 id="empty-title" className="empty__title">
        {t("empty.title")}
      </h2>
      <ol className="empty__steps">
        {(["empty.step1", "empty.step2", "empty.step3"] as const).map((k) => (
          <li key={k}>{t(k)}</li>
        ))}
      </ol>
      <p className="empty__label">{t("empty.formats")}</p>
      <ul className="chips">
        {WRITABLE_FORMATS.map((f) => (
          <li key={f}>
            <Chip className="mono">{formatLabel(f)}</Chip>
          </li>
        ))}
      </ul>
    </section>
  );
}
