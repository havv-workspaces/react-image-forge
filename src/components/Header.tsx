import { Moon, ShieldCheck, Sun } from "lucide-react";
import type { Lang, Translate } from "../i18n";
import type { Theme } from "../theme";

interface Props {
  t: Translate;
  lang: Lang;
  theme: Theme;
  onLang: (l: Lang) => void;
  onTheme: () => void;
}

export function Header({ t, lang, theme, onLang, onTheme }: Props) {
  return (
    <header className="header">
      <div className="header__bar">
        <p className="brand">
          <span className="brand__mark" aria-hidden="true">
            <span />
          </span>
          <span className="brand__name">{t("app.name")}</span>
        </p>
        <div className="header__controls">
          <div className="seg" role="group" aria-label={t("nav.language")}>
            {(["en", "vi"] as const).map((l) => (
              <button key={l} type="button" className="seg__btn" aria-pressed={lang === l} lang={l} onClick={() => onLang(l)}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onTheme}
            aria-label={theme === "dark" ? t("theme.light") : t("theme.dark")}
            title={theme === "dark" ? t("theme.light") : t("theme.dark")}
          >
            {theme === "dark" ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <div className="hero">
        <h1 className="hero__title">{t("app.tagline")}</h1>
        <p className="privacy">
          <ShieldCheck size={18} aria-hidden="true" />
          <span>{t("privacy")}</span>
        </p>
      </div>
    </header>
  );
}
