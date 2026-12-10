import { useEffect, useRef, useState, type FormEvent } from "react";
import { INCOME_BRACKETS } from "../data/income-brackets";
import type { ApplicationDraft } from "../form/application";
import { errorMessageKey } from "../form/errors";
import { validateIncomeStep } from "../form/income";
import { useI18n } from "../i18n/useI18n";
import { fieldId } from "./fieldId";

interface Props {
  draft: ApplicationDraft;
  onChange: (bracketId: string) => void;
  onBack: () => void;
  /** Called only when a bracket is chosen. In edit mode this is the Save button. */
  onNext: () => void;
  /** Set when the step is open for editing from the review: Cancel and Save replace Back and Next. */
  onCancel?: () => void;
}

const NAME = "incomeBracket";

/** Step 2: one radio per income bracket, rendered from `src/data/income-brackets.json`. */
export function IncomeStep({ draft, onChange, onBack, onNext, onCancel }: Props) {
  const { t, lang } = useI18n();
  const [submitted, setSubmitted] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const groupRef = useRef<HTMLFieldSetElement>(null);

  const result = validateIncomeStep(draft);
  const code = submitted ? result.errors.incomeBracket : undefined;
  const errorId = `${fieldId(NAME)}-error`;

  // Focus moves after the render that shows the error, so the group's description is there.
  useEffect(() => {
    if (focusRequest > 0) groupRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [focusRequest]);

  function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (result.ok) onNext();
    else setFocusRequest((n) => n + 1);
  }

  return (
    <form noValidate onSubmit={submit}>
      <fieldset
        ref={groupRef}
        id={fieldId(NAME)}
        className={code ? "radio-group field-invalid" : "radio-group"}
        role="radiogroup"
        aria-required="true"
        aria-invalid={code ? true : undefined}
        aria-describedby={code ? errorId : undefined}
      >
        <legend>{t("income.legend")}</legend>
        {code ? (
          <p id={errorId} className="field-error">
            <span className="sr-only">{t("form.errorPrefix")} </span>
            {t(errorMessageKey(NAME, code))}
          </p>
        ) : null}
        <div className="radio-list">
          {INCOME_BRACKETS.map((bracket) => (
            <label key={bracket.id} className="radio">
              <input
                type="radio"
                name={NAME}
                value={bracket.id}
                checked={draft.incomeBracket === bracket.id}
                onChange={() => onChange(bracket.id)}
              />
              <span>{t(bracket.labelKey[lang])}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="actions">
        <button type="button" className="btn" onClick={onCancel ?? onBack}>
          {t(onCancel ? "flow.cancel" : "flow.back")}
        </button>
        <button type="submit" className="btn btn-primary">
          {t(onCancel ? "flow.save" : "flow.next")}
        </button>
      </div>
    </form>
  );
}
