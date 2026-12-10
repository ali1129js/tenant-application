import type { ApplicationDraft } from "../form/application";
import { RING_CIRCUMFERENCE, RING_RADIUS, ringOffset } from "../form/ring";
import { PROGRESS_FIELDS, progressPercent, validFieldCount } from "../form/progress";
import { useI18n } from "../i18n/useI18n";

interface Props {
  draft: ApplicationDraft;
}

/**
 * A circular progress ring that counts **valid** fields (see `progressPercent`). The ring is a
 * `progressbar` with a name and a text value ("2 of 5 fields valid"); the drawing is hidden from
 * assistive technology because the same facts are in the attributes and the visible text.
 * It only animates when the page has motion on (see `.ring-value` in index.css).
 */
export function ProgressRing({ draft }: Props) {
  const { t } = useI18n();
  const percent = progressPercent(draft);
  const valueText = t("progress.fields", {
    count: validFieldCount(draft),
    total: PROGRESS_FIELDS.length,
  });
  return (
    <div
      className="progress-ring"
      role="progressbar"
      aria-label={t("progress.label")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={valueText}
    >
      <svg viewBox="0 0 100 100" className="ring-svg" aria-hidden="true" focusable="false">
        <circle className="ring-track" cx="50" cy="50" r={RING_RADIUS} />
        <circle
          className="ring-value"
          cx="50"
          cy="50"
          r={RING_RADIUS}
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={ringOffset(percent)}
          transform="rotate(-90 50 50)"
        />
        <text className="ring-percent" x="50" y="50" textAnchor="middle" dominantBaseline="central">
          {t("progress.percent", { percent })}
        </text>
      </svg>
      <p className="ring-caption">{valueText}</p>
    </div>
  );
}
