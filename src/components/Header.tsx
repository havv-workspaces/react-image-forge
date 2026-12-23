import { IconButton, Segmented, ThemeSwitch, ToolSwitcher } from "@workspaces/shared";
import { Cog, RefreshCw, Sigma, Sparkles, Terminal } from "lucide-react";
import type { Lang, Translate } from "../i18n";
import type { AppTheme } from "../theme/themes";

interface Props {
  t: Translate;
  lang: Lang;
  theme: AppTheme;
  onLang: (l: Lang) => void;
  onTheme: (theme: AppTheme) => void;
  onBackground: () => void;
}

const LANG_ITEMS = [
  { value: "en", label: "EN" },
  { value: "vi", label: "VI" },
] as const;

export function Header({ t, lang, theme, onLang, onTheme, onBackground }: Props) {
  return (
    <header className="header">
      <div className="header__bar">
        <p className="brand">
          <img className="brand__logo" src="/brand/mun-logo.webp" alt="" aria-hidden="true" draggable={false} width={40} height={40} decoding="async" />
          <span className="brand__name">{t("app.name")}</span>
        </p>
        <div className="header__controls">
          <ToolSwitcher
            label={t("nav.tools")}
            current="image"
            tools={[
              { id: "image", label: t("nav.tool.image"), href: "/" },
              { id: "audio", label: t("nav.tool.audio"), href: "https://audio-forge.havv-tools.workers.dev/" },
            ]}
          />
          <Segmented items={LANG_ITEMS} value={lang} onChange={onLang} label={t("nav.language")} />
          <ThemeSwitch
            label={t("nav.theme")}
            value={theme}
            onChange={(v) => onTheme(v as AppTheme)}
            themes={[
              { value: "notebook", label: t("theme.notebook"), icon: <Sigma size={18} aria-hidden="true" /> },
              { value: "workshop", label: t("theme.workshop"), icon: <Cog size={18} aria-hidden="true" /> },
              { value: "starry", label: t("theme.starry"), icon: <Sparkles size={18} aria-hidden="true" /> },
              { value: "terminal", label: t("theme.terminal"), icon: <Terminal size={18} aria-hidden="true" /> },
            ]}
          />
          <IconButton label={t("nav.background")} onClick={onBackground}>
            <RefreshCw size={18} aria-hidden="true" />
          </IconButton>
        </div>
      </div>
      <div className="hero">
        <h1 className="hero__title">{t("app.tagline")}</h1>
      </div>
    </header>
  );
}
