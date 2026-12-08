import { useI18n } from "../i18n/useI18n";
import type { Motion } from "../lib/prefs";

interface Props {
  value: Motion;
  onChange: (motion: Motion) => void;
  /** True when the operating system asks for reduced motion: the toggle is then locked to static. */
  locked?: boolean;
}

/** Sits next to the scheme switch. Static by default; locked off by prefers-reduced-motion. */
export function MotionToggle({ value, onChange, locked = false }: Props) {
  const { t } = useI18n();
  const on = value === "animated" && !locked;
  return (
    <button
      type="button"
      className="segment toggle"
      aria-pressed={on}
      disabled={locked}
      title={locked ? t("motion.lockedTitle") : undefined}
      onClick={() => onChange(on ? "static" : "animated")}
    >
      {t("motion.label", { state: t(on ? "motion.on" : "motion.off") })}
      {locked ? t("motion.systemSuffix") : ""}
    </button>
  );
}
