import { useEffect, useRef, useState } from "react";
import { EMPTY_DRAFT, type ApplicationDraft } from "../form/application";
import { STEP_IDS, isStepComplete, stepNumber, type StepId } from "../form/steps";
import { useStepNavigation } from "../form/useStepNavigation";
import { useI18n } from "../i18n/useI18n";
import { DetailsStep } from "./DetailsStep";
import { Stepper } from "./Stepper";

interface Props {
  /** Where the draft starts. Later cards load a saved draft here. */
  initialDraft?: ApplicationDraft;
}

/** The step shell: stepper, a heading that takes focus on every step change, and the step body. */
export function ApplicationFlow({ initialDraft = EMPTY_DRAFT }: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<ApplicationDraft>(initialDraft);
  const { step, goTo } = useStepNavigation(draft);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef<StepId>(step);

  // Move focus to the heading when the step changes, but not on the first render.
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    headingRef.current?.focus();
  }, [step]);

  const index = STEP_IDS.indexOf(step);
  const previous = STEP_IDS[index - 1];
  const next = STEP_IDS[index + 1];

  return (
    <>
      <Stepper current={step} draft={draft} onSelect={goTo} />
      <section className="panel card-3d" aria-labelledby="step-title">
        <h2 id="step-title" ref={headingRef} tabIndex={-1} className="step-title">
          {t("flow.heading", {
            step: stepNumber(step),
            total: STEP_IDS.length,
            name: t(`flow.step.${step}`),
          })}
        </h2>
        {step === "details" ? (
          <DetailsStep
            draft={draft}
            onChange={(field, value) => setDraft((previous) => ({ ...previous, [field]: value }))}
            onNext={() => goTo("income")}
          />
        ) : (
          <>
            <p>{t(step === "review" ? "flow.review.placeholder" : "flow.placeholder")}</p>
            <div className="actions">
              {previous ? (
                <button type="button" className="btn" onClick={() => goTo(previous)}>
                  {t("flow.back")}
                </button>
              ) : null}
              {next ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!isStepComplete(step, draft)}
                  onClick={() => goTo(next)}
                >
                  {t("flow.next")}
                </button>
              ) : null}
            </div>
          </>
        )}
      </section>
    </>
  );
}
