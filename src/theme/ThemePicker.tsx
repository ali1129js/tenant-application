import { useI18n } from "../i18n/useI18n";
import { THEMES } from "../lib/prefs";
import type { Theme } from "../lib/prefs";

interface Props {
  value: Theme;
  onChange: (theme: Theme) => void;
}

/** Sits next to the scheme switch and the motion toggle. Neon is labelled optional. */
export function ThemePicker({ value, onChange }: Props) {
  const { t } = useI18n();
  return (
    <select
      className="theme-select"
      aria-label={t("theme.label")}
      value={value}
      onChange={(event) => {
        const next = event.target.value;
        if ((THEMES as readonly string[]).includes(next)) onChange(next as Theme);
      }}
    >
      {THEMES.map((id) => (
        <option key={id} value={id}>
          {t(`theme.${id}`)}
        </option>
      ))}
    </select>
  );
}
