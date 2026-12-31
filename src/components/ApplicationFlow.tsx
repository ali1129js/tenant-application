import { useEffect, useRef, useState } from "react";
import { EMPTY_DRAFT, type ApplicationDraft } from "../form/application";
import { clearDraft, saveDraft } from "../lib/draft-storage";
import { makeDemoReference } from "../form/reference";
import { STEP_IDS, isEditableStep, stepNumber } from "../form/steps";
import { useStepNavigation } from "../form/useStepNavigation";
import { useI18n } from "../i18n/useI18n";
import { DetailsStep } from "./DetailsStep";
import { DraftBar } from "./DraftBar";
import { EditStep } from "./EditStep";
import { IncomeStep } from "./IncomeStep";
import { ProgressRing } from "./ProgressRing";
import { ReviewStep } from "./ReviewStep";
import { Stepper } from "./Stepper";

interface Props {
  /** Where the draft starts (the saved draft, when there is one). */
  initialDraft?: ApplicationDraft;
  /** True when an older or unreadable saved draft was kept as a backup instead of loaded. */
  keptOldDraft?: boolean;
  /**
   * APF-23: when the form is filled in for one rental unit, drafts and the submitted application
   * are stored for that unit instead of the standalone localStorage draft.
   */
  unitScope?: UnitScope;
}

export interface UnitScope {
  unitName: string;
  saveDraft: (draft: ApplicationDraft) => Promise<boolean>;
  clearDraft: () => Promise<boolean>;
  /** Saves the application to the unit. Resolves false when saving failed; the draft then stays. */
  submit: (draft: ApplicationDraft) => Promise<boolean>;
}

const SAVE_DELAY_MS = 500;

/** The step shell: stepper, a heading that takes focus on every step change, and the step body. */
export function ApplicationFlow({
  initialDraft = EMPTY_DRAFT,
  keptOldDraft = false,
  unitScope,
}: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<ApplicationDraft>(initialDraft);
  const [reference, setReference] = useState<string | undefined>(undefined);
  const { step, edit, goTo } = useStepNavigation(draft);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownView = useRef<string>(`${step}:${edit}`);
  const [saved, setSaved] = useState(false);
  const [keptOld, setKeptOld] = useState(keptOldDraft);
  // The draft last handled by autosave. A draft that is not this one still has to be written.
  const handled = useRef<ApplicationDraft>(initialDraft);
  const latest = useRef<ApplicationDraft>(initialDraft);
  // True between the demo send and the next reset. A sent application is no longer a draft, so
  // autosave must not write it back (APF-13).
  const sent = useRef(false);
  useEffect(() => {
    latest.current = draft;
  }, [draft]);

  // Save after a pause in typing. The first render and a deliberate delete write nothing.
  useEffect(() => {
    if (handled.current === draft || sent.current) return;
    setSaved(false);
    const timer = window.setTimeout(() => {
      if (sent.current) return;
      handled.current = draft;
      if (unitScope) {
        void unitScope.saveDraft(draft).then((ok) => {
          if (ok) setSaved(true);
        });
      } else if (saveDraft(draft)) setSaved(true);
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draft]);

  // Do not lose the last edits when the page is left or the flow unmounts.
  useEffect(() => {
    const flush = () => {
      if (handled.current === latest.current || sent.current) return;
      handled.current = latest.current;
      if (unitScope) void unitScope.saveDraft(latest.current);
      else saveDraft(latest.current);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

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
  const hasDraft = Object.values(draft).some((value) => value !== "");

  /** Back to an empty form at step 1: no draft, no demo reference, nothing saved. */
  function resetFlow() {
    sent.current = false;
    if (unitScope) void unitScope.clearDraft();
    else clearDraft();
    handled.current = EMPTY_DRAFT;
    setDraft(EMPTY_DRAFT);
    setReference(undefined);
    setSaved(false);
    setKeptOld(false);
    goTo("details", { replace: true });
    headingRef.current?.focus();
  }

  /** The demo send: show the confirmation and drop the saved draft, or a reload would bring it back. */
  const [submitError, setSubmitError] = useState(false);

  async function sendDemo() {
    if (unitScope) {
      // Save to the unit first; only a successful save clears the unit draft.
      const ok = await unitScope.submit(draft);
      if (!ok) {
        setSubmitError(true);
        return;
      }
      setSubmitError(false);
      sent.current = true;
      handled.current = draft;
      setSaved(false);
      setReference(makeDemoReference());
      return;
    }
    sent.current = true;
    clearDraft();
    handled.current = draft;
    setSaved(false);
    setReference(makeDemoReference());
  }

  return (
    <>
      {unitScope ? (
        <section className="panel" aria-labelledby="unit-application-title">
          <h2 id="unit-application-title">{t("unitApp.forUnit", { name: unitScope.unitName })}</h2>
          <p className="small muted">{t("unitApp.privacy")}</p>
        </section>
      ) : null}
      {submitError ? (
        <p role="alert" className="alert">
          {t("unitApp.saveFailed")}
        </p>
      ) : null}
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
              onFillAddress={(parts) => setDraft((previous) => ({ ...previous, ...parts }))}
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
              onSubmit={sendDemo}
              onStartNew={resetFlow}
            />
          )}
        </section>
      </div>
      <DraftBar
        saved={saved}
        keptOld={keptOld}
        // A sent application is no longer a draft, so there is nothing to delete (APF-16).
        hasDraft={hasDraft && reference === undefined}
        onDelete={resetFlow}
      />
    </>
  );
}
