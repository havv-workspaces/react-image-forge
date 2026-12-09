import { ShieldCheck } from "lucide-react";
import type { Translate } from "../i18n";

export function Privacy({ t }: { t: Translate }) {
  return (
    <p className="privacy">
      <ShieldCheck size={18} aria-hidden="true" />
      <span>{t("privacy")}</span>
    </p>
  );
}
