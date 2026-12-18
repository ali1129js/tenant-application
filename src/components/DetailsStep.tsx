import { useEffect, useState, type FormEvent } from "react";
import type { ApplicationDraft } from "../form/application";
import type { AddressParts } from "../form/address";
import {
  DETAILS_FIELDS,
  PERSONAL_FIELDS,
  validateDetailsStep,
  type DetailsField,
  type PersonalField,
} from "../form/details";
import { AddressFields } from "./AddressFields";
import { errorMessageKey } from "../form/errors";
import { useI18n } from "../i18n/useI18n";
import { ErrorSummary } from "./ErrorSummary";
import { fieldId } from "./fieldId";
import { TextField } from "./TextField";

interface Props {
  draft: ApplicationDraft;
  onChange: (field: DetailsField, value: string) => void;
  /** Fill several address fields at once after a suggestion was picked. */
  onFillAddress: (parts: AddressParts) => void;
  /** Called only when every field is valid. In edit mode this is the Save button. */
  onNext: () => void;
  /** Set when the step is open for editing from the review: Cancel and Save replace Next. */
  onCancel?: () => void;
}

const FIELD_PROPS = {
  firstName: { type: "text", autoComplete: "given-name" },
  lastName: { type: "text", autoComplete: "family-name" },
  email: { type: "email", autoComplete: "email", inputMode: "email", hint: true },
  phone: { type: "tel", autoComplete: "tel", inputMode: "tel", hint: true },
} as const;

/** Step 1: personal details. Errors show after Next, and after blur once a field was touched. */
export function DetailsStep({ draft, onChange, onFillAddress, onNext, onCancel }: Props) {
  const { t } = useI18n();
  const [touched, setTouched] = useState<Partial<Record<DetailsField, true>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [focusRequest, setFocusRequest] = useState<{ field: DetailsField; n: number } | null>(null);

  const result = validateDetailsStep(draft);
  const shown = DETAILS_FIELDS.flatMap((field) => {
    const code = result.errors[field];
    if (code === undefined || !(submitted || touched[field])) return [];
    return [{ field, message: t(errorMessageKey(field, code)) }];
  });
  const messageFor = (field: DetailsField) => shown.find((item) => item.field === field)?.message;

  // Focus moves after the render that shows the errors, so the field's description is there.
  useEffect(() => {
    if (focusRequest) document.getElementById(fieldId(focusRequest.field))?.focus();
  }, [focusRequest]);

  function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (result.ok) {
      onNext();
      return;
    }
    const first = DETAILS_FIELDS.find((field) => result.errors[field] !== undefined);
    if (first) setFocusRequest((previous) => ({ field: first, n: (previous?.n ?? 0) + 1 }));
  }

  return (
    <form noValidate onSubmit={submit}>
      <ErrorSummary items={submitted ? shown : []} />
      <p className="form-note">{t("form.required")}</p>
      <div className="field-grid">
        {PERSONAL_FIELDS.map((field: PersonalField) => {
          const props = FIELD_PROPS[field];
          return (
            <TextField
              key={field}
              name={field}
              label={t(`form.label.${field}`)}
              type={props.type}
              autoComplete={props.autoComplete}
              {...("inputMode" in props ? { inputMode: props.inputMode } : {})}
              {...("hint" in props ? { hint: t(`form.hint.${field}`) } : {})}
              value={draft[field]}
              error={messageFor(field)}
              onChange={(value) => onChange(field, value)}
              onBlur={() => setTouched((previous) => ({ ...previous, [field]: true }))}
            />
          );
        })}
      </div>
      <AddressFields
        draft={draft}
        onChange={onChange}
        onFill={onFillAddress}
        onBlur={(field) => setTouched((previous) => ({ ...previous, [field]: true }))}
        errorFor={messageFor}
      />
      <div className="actions">
        {onCancel ? (
          <button type="button" className="btn" onClick={onCancel}>
            {t("flow.cancel")}
          </button>
        ) : null}
        <button type="submit" className="btn btn-primary">
          {t(onCancel ? "flow.save" : "flow.next")}
        </button>
      </div>
    </form>
  );
}
