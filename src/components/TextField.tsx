import type { HTMLInputAutoCompleteAttribute, HTMLInputTypeAttribute } from "react";
import { useI18n } from "../i18n/useI18n";
import { fieldId } from "./fieldId";
import { FormField } from "./FormField";

interface Props {
  name: string;
  label: string;
  type: HTMLInputTypeAttribute;
  autoComplete: HTMLInputAutoCompleteAttribute;
  inputMode?: "text" | "email" | "tel";
  value: string;
  /** The message to show, already in the current language. Absent when the field is fine. */
  error?: string | undefined;
  hint?: string | undefined;
  onChange: (value: string) => void;
  onBlur: () => void;
}

/** A labelled input. Its error and hint are tied to it with aria-describedby. */
export function TextField({
  name,
  label,
  type,
  autoComplete,
  inputMode,
  value,
  error,
  hint,
  onChange,
  onBlur,
}: Props) {
  const { t } = useI18n();
  const id = fieldId(name);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : "", error ? errorId : ""].filter(Boolean).join(" ");
  return (
    <FormField label={label} htmlFor={id} invalid={Boolean(error)}>
      {hint ? (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="field-error">
          <span className="sr-only">{t("form.errorPrefix")} </span>
          {error}
        </p>
      ) : null}
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        {...(inputMode ? { inputMode } : {})}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
    </FormField>
  );
}
