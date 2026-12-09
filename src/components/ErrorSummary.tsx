import { useI18n } from "../i18n/useI18n";
import { fieldId } from "./fieldId";

export interface SummaryItem {
  field: string;
  message: string;
}

/**
 * Lists every error at the top of the step. Each item is a link to its field. Focus does not
 * go here: on a failed Next it goes to the first field with an error, whose own message is read
 * through aria-describedby, so the visitor hears each error once.
 */
export function ErrorSummary({ items }: { items: readonly SummaryItem[] }) {
  const { t } = useI18n();
  if (items.length === 0) return null;
  return (
    <section className="error-summary" aria-labelledby="error-summary-title">
      <h3 id="error-summary-title">{t("form.summary.title")}</h3>
      <ul>
        {items.map(({ field, message }) => (
          <li key={field}>
            <a
              href={`#${fieldId(field)}`}
              onClick={(event) => {
                event.preventDefault();
                document.getElementById(fieldId(field))?.focus();
              }}
            >
              {message}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
