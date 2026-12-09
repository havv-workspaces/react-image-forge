import { Segmented, ThemeToggle, type Theme } from "@workspaces/shared";
import type { Lang, Translate } from "../i18n";

interface Props {
  t: Translate;
  lang: Lang;
  theme: Theme;
  onLang: (l: Lang) => void;
  onTheme: () => void;
}

const LANG_ITEMS = [
  { value: "en", label: "EN" },
  { value: "vi", label: "VI" },
] as const;

export function Header({ t, lang, theme, onLang, onTheme }: Props) {
  return (
    <header className="header">
      <div className="header__bar">
        <p className="brand">
          <img className="brand__logo" src="/brand/mun-logo.webp" alt="" width={40} height={40} />
          <span className="brand__name">{t("app.name")}</span>
        </p>
        <div className="header__controls">
          <Segmented items={LANG_ITEMS} value={lang} onChange={onLang} label={t("nav.language")} />
          <ThemeToggle theme={theme} onToggle={onTheme} labelToLight={t("theme.light")} labelToDark={t("theme.dark")} />
        </div>
      </div>
      <div className="hero">
        <h1 className="hero__title">{t("app.tagline")}</h1>
      </div>
    </header>
  );
}
