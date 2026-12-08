import { useI18n } from "../i18n/useI18n";
import { SCHEMES } from "../lib/prefs";
import type { Scheme } from "../lib/prefs";

interface Props {
  value: Scheme;
  onChange: (scheme: Scheme) => void;
}

export function SchemeSwitch({ value, onChange }: Props) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={t("scheme.label")} className="segmented">
      {SCHEMES.map((name) => (
        <button
          key={name}
          type="button"
          className="segment"
          aria-pressed={value === name}
          onClick={() => onChange(name)}
        >
          {t(`scheme.${name}`)}
        </button>
      ))}
    </div>
  );
}
