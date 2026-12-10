import { Chip } from "@workspaces/shared";
import { Cat } from "./Cat";
import { formatLabel, WRITABLE_FORMATS } from "../formats";
import type { Translate } from "../i18n";

export function EmptyState({ t, variant = "convert" }: { t: Translate; variant?: "convert" | "edit" }) {
  const edit = variant === "edit";
  return (
    <section className="empty" aria-labelledby="empty-title">
      <Cat size="large" />
      <h2 id="empty-title" className="empty__title">
        {t(edit ? "empty.editTitle" : "empty.title")}
      </h2>
      <ol className="empty__steps">
        {(edit ? (["empty.editStep1", "empty.editStep2", "empty.editStep3"] as const) : (["empty.step1", "empty.step2", "empty.step3"] as const)).map((k) => (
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
