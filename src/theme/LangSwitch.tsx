import { useI18n } from "../i18n/useI18n";
import { LANGS } from "../i18n/lang";
import type { Lang } from "../i18n/lang";

interface Props {
  value: Lang;
  onChange: (lang: Lang) => void;
}

/**
 * EN / DE switch next to the theme and motion controls. Each button names its language in that
 * language (aria-label and lang attribute), so a screen reader pronounces it correctly.
 */
export function LangSwitch({ value, onChange }: Props) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={t("lang.label")} className="segmented lang-switch">
      {LANGS.map((code) => (
        <button
          key={code}
          type="button"
          className="segment"
          lang={code}
          aria-label={t(`lang.name.${code}`)}
          aria-pressed={value === code}
          onClick={() => onChange(code)}
        >
          {t(`lang.short.${code}`)}
        </button>
      ))}
    </div>
  );
}
