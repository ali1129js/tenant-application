import { useEffect, useRef } from "react";
import { INCOME_BRACKETS } from "../data/income-brackets";
import { validateApplication, type ApplicationDraft } from "../form/application";
import { DETAILS_FIELDS } from "../form/details";
import type { EditableStepId } from "../form/steps";
import { useI18n } from "../i18n/useI18n";

interface Props {
  draft: ApplicationDraft;
  /** Open one step for editing. */
  onEdit: (step: EditableStepId) => void;
  onBack: () => void;
  /** Called only when both steps are valid. */
  onSubmit: () => void;
  /** Called from the confirmation: empty the form and go back to step 1. */
  onStartNew: () => void;
  /** The made-up reference number once the demo application was "sent", else undefined. */
  reference?: string | undefined;
}

/** Step 3: every answer in a definition list, an Edit button per section, and the demo send. */
export function ReviewStep({ draft, onEdit, onBack, onSubmit, onStartNew, reference }: Props) {
  const { t, lang } = useI18n();
  const confirmationRef = useRef<HTMLDivElement>(null);
  const valid = validateApplication(draft).ok;
  const sent = reference !== undefined;
  const bracket = INCOME_BRACKETS.find((b) => b.id === draft.incomeBracket);

  // The send button disappears when it is used, so focus moves to the confirmation.
  useEffect(() => {
    if (sent) confirmationRef.current?.focus();
  }, [sent]);

  function section(step: EditableStepId, rows: { term: string; value: string }[]) {
    const titleId = `review-${step}-title`;
    return (
      <section className="review-section" aria-labelledby={titleId}>
        <div className="review-section-head">
          <h3 id={titleId}>{t(`flow.step.${step}`)}</h3>
          {sent ? null : (
            <button
              type="button"
              className="btn btn-small"
              aria-label={t(`review.edit.${step}`)}
              onClick={() => onEdit(step)}
            >
              {t("review.edit")}
            </button>
          )}
        </div>
        <dl className="review-list">
          {rows.map((row) => (
            <div key={row.term} className="review-row">
              <dt>{row.term}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    );
  }

  return (
    <div className="review">
      <p>{t("review.intro")}</p>
      {section(
        "details",
        DETAILS_FIELDS.map((field) => ({ term: t(`form.label.${field}`), value: draft[field] })),
      )}
      {section("income", [
        { term: t("income.legend"), value: bracket ? t(bracket.labelKey[lang]) : "" },
      ])}
      {sent ? (
        <div ref={confirmationRef} role="status" tabIndex={-1} className="confirmation">
          <p className="confirmation-title">{t("review.sent.title")}</p>
          <p>
            {t("review.sent.reference")} <strong className="reference">{reference}</strong>
          </p>
          <button type="button" className="btn" onClick={onStartNew}>
            {t("review.sent.new")}
          </button>
        </div>
      ) : (
        <div className="actions">
          <button type="button" className="btn" onClick={onBack}>
            {t("flow.back")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!valid}
            aria-describedby={valid ? undefined : "review-blocked"}
            onClick={() => {
              if (valid) onSubmit();
            }}
          >
            {t("review.submit")}
          </button>
          {valid ? null : (
            <p id="review-blocked" className="form-note">
              {t("review.blocked")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
