import { useState } from "react";
import type { ApplicationDraft } from "../form/application";
import type { EditableStepId } from "../form/steps";
import { useI18n } from "../i18n/useI18n";
import { DetailsStep } from "./DetailsStep";
import { IncomeStep } from "./IncomeStep";

interface Props {
  step: EditableStepId;
  /** The saved draft. The edit works on its own copy and only hands it back on Save. */
  draft: ApplicationDraft;
  onSave: (edited: ApplicationDraft) => void;
  onCancel: () => void;
}

/**
 * One step opened for editing from the review. The visitor types into a copy of the draft that
 * lives only as long as this component, so Cancel, the back button and a reload all leave the
 * saved answers untouched, and Save is the single way a change gets through.
 */
export function EditStep({ step, draft, onSave, onCancel }: Props) {
  const { t } = useI18n();
  const [working, setWorking] = useState<ApplicationDraft>(draft);
  return (
    <>
      <p className="form-note">{t("flow.editNote")}</p>
      {step === "details" ? (
        <DetailsStep
          draft={working}
          onChange={(field, value) => setWorking((previous) => ({ ...previous, [field]: value }))}
          onFillAddress={(parts) => setWorking((previous) => ({ ...previous, ...parts }))}
          onNext={() => onSave(working)}
          onCancel={onCancel}
        />
      ) : (
        <IncomeStep
          draft={working}
          onChange={(incomeBracket) => setWorking((previous) => ({ ...previous, incomeBracket }))}
          onBack={onCancel}
          onNext={() => onSave(working)}
          onCancel={onCancel}
        />
      )}
    </>
  );
}
