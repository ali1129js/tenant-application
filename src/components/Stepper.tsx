import type { ApplicationDraft } from "../form/application";
import { STEP_IDS, stepStatus, type StepId } from "../form/steps";
import { useI18n } from "../i18n/useI18n";

interface Props {
  current: StepId;
  draft: ApplicationDraft;
  onSelect: (step: StepId) => void;
}

/**
 * The step list. The status is written out as text, not only shown by colour. Steps the
 * visitor can open are buttons; locked steps are plain text, so there is nothing to tab to.
 */
export function Stepper({ current, draft, onSelect }: Props) {
  const { t } = useI18n();
  return (
    <nav aria-label={t("flow.stepsLabel")}>
      <ol className="stepper">
        {STEP_IDS.map((id, index) => {
          const status = stepStatus(id, current, draft);
          const name = t(`flow.step.${id}`);
          const body = (
            <>
              <span className="step-num" aria-hidden="true">
                {index + 1}
              </span>
              <span className="step-name">{name}</span>
              <span className="step-status">{t(`flow.status.${status}`)}</span>
            </>
          );
          return (
            <li key={id} className={`step step-${status}`}>
              {status === "current" ? (
                <span className="step-body" aria-current="step">
                  {body}
                </span>
              ) : status === "locked" ? (
                <span className="step-body">{body}</span>
              ) : (
                <button
                  type="button"
                  className="step-body step-button"
                  onClick={() => onSelect(id)}
                >
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
