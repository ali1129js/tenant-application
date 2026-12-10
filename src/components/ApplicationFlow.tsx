import { useEffect, useRef, useState } from "react";
import { EMPTY_DRAFT, type ApplicationDraft } from "../form/application";
import { makeDemoReference } from "../form/reference";
import { STEP_IDS, isEditableStep, stepNumber } from "../form/steps";
import { useStepNavigation } from "../form/useStepNavigation";
import { useI18n } from "../i18n/useI18n";
import { DetailsStep } from "./DetailsStep";
import { EditStep } from "./EditStep";
import { IncomeStep } from "./IncomeStep";
import { ProgressRing } from "./ProgressRing";
import { ReviewStep } from "./ReviewStep";
import { Stepper } from "./Stepper";

interface Props {
  /** Where the draft starts. Later cards load a saved draft here. */
  initialDraft?: ApplicationDraft;
}

/** The step shell: stepper, a heading that takes focus on every step change, and the step body. */
export function ApplicationFlow({ initialDraft = EMPTY_DRAFT }: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<ApplicationDraft>(initialDraft);
  const [reference, setReference] = useState<string | undefined>(undefined);
  const { step, edit, goTo } = useStepNavigation(draft);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownView = useRef<string>(`${step}:${edit}`);

  // Move focus to the heading when the step (or edit mode) changes, but not on the first render.
  useEffect(() => {
    const view = `${step}:${edit}`;
    if (shownView.current === view) return;
    shownView.current = view;
    headingRef.current?.focus();
  }, [step, edit]);

  const stepName = t(`flow.step.${step}`);
  const heading = edit
    ? t("flow.editHeading", { name: stepName })
    : t("flow.heading", { step: stepNumber(step), total: STEP_IDS.length, name: stepName });
  const backToReview = () => goTo("review", { replace: true });

  return (
    <>
      {edit ? null : <Stepper current={step} draft={draft} onSelect={goTo} />}
      <div className="flow-body">
        <ProgressRing draft={draft} />
        <section className="panel card-3d" aria-labelledby="step-title">
          <h2 id="step-title" ref={headingRef} tabIndex={-1} className="step-title">
            {heading}
          </h2>
          {edit && isEditableStep(step) ? (
            <EditStep
              step={step}
              draft={draft}
              onSave={(edited) => {
                setDraft(edited);
                backToReview();
              }}
              onCancel={backToReview}
            />
          ) : step === "details" ? (
            <DetailsStep
              draft={draft}
              onChange={(field, value) => setDraft((previous) => ({ ...previous, [field]: value }))}
              onNext={() => goTo("income")}
            />
          ) : step === "income" ? (
            <IncomeStep
              draft={draft}
              onChange={(incomeBracket) => setDraft((previous) => ({ ...previous, incomeBracket }))}
              onBack={() => goTo("details")}
              onNext={() => goTo("review")}
            />
          ) : (
            <ReviewStep
              draft={draft}
              reference={reference}
              onEdit={(editStep) => goTo(editStep, { edit: true })}
              onBack={() => goTo("income")}
              onSubmit={() => setReference(makeDemoReference())}
            />
          )}
        </section>
      </div>
    </>
  );
}
