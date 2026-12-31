import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { AddressField, AddressParts } from "../form/address";
import type { ApplicationDraft } from "../form/application";
import {
  DEBOUNCE_MS,
  MIN_QUERY_LENGTH,
  fetchAddressSuggestions,
  type AddressSuggestion,
} from "../lib/photon";
import { useI18n } from "../i18n/useI18n";
import { fieldId } from "./fieldId";
import { TextField } from "./TextField";
import { FormField } from "./FormField";

interface Props {
  draft: ApplicationDraft;
  onChange: (field: AddressField, value: string) => void;
  /** Fill several address fields at once after a suggestion was picked. */
  onFill: (parts: AddressParts) => void;
  onBlur: (field: AddressField) => void;
  errorFor: (field: AddressField) => string | undefined;
}

const OSM_COPYRIGHT = "https://www.openstreetmap.org/copyright";
const OTHER_FIELDS = [
  { field: "houseNumber", autoComplete: "off", inputMode: "text" },
  { field: "postalCode", autoComplete: "postal-code", inputMode: "text" },
  { field: "city", autoComplete: "address-level2", inputMode: "text" },
] as const;

type Status = "idle" | "loading" | "done" | "unavailable";

/**
 * The home address: street and house number, postal code and city, all typed by hand.
 * The street field can also be an ARIA 1.2 combobox with suggestions from Photon, but only after
 * the visitor opts in (off by default), because then the typed text is sent to that service.
 * Suggestions are a shortcut only: ignoring them, or the service being down, never blocks typing.
 */
export function AddressFields({ draft, onChange, onFill, onBlur, errorFor }: Props) {
  const { t, tn, lang } = useI18n();
  const [enabled, setEnabled] = useState(false);
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [status, setStatus] = useState<Status>("idle");
  // What the visitor typed. Suggestions are only looked up for typing, not for a filled value.
  const [typed, setTyped] = useState<string | null>(null);
  const listId = useId();
  const request = useRef<AbortController | null>(null);
  const sequence = useRef(0);

  const streetId = fieldId("street");
  const hintId = `${streetId}-hint`;
  const errorId = `${streetId}-error`;
  const error = errorFor("street");
  const optionId = (index: number) => `${listId}-option-${index}`;

  function cancelPending() {
    request.current?.abort();
    request.current = null;
    sequence.current += 1;
  }

  function close() {
    setOpen(false);
    setActive(-1);
  }

  // Look up suggestions after a pause in typing. Every newer lookup cancels the earlier request,
  // and an answer that is no longer the newest one is ignored even if it arrives late.
  useEffect(() => {
    if (!enabled || typed === null) return;
    const query = typed.trim();
    cancelPending();
    // Too short to look up: the change handler already cleared the list.
    if (query.length < MIN_QUERY_LENGTH) return;
    const mine = sequence.current;
    const timer = window.setTimeout(() => {
      const controller = new AbortController();
      request.current = controller;
      setStatus("loading");
      fetchAddressSuggestions(query, lang, controller.signal)
        .then((found) => {
          if (mine !== sequence.current) return;
          setSuggestions(found);
          setStatus("done");
          setActive(-1);
          setOpen(found.length > 0);
        })
        .catch(() => {
          if (mine !== sequence.current || controller.signal.aborted) return;
          setSuggestions([]);
          setStatus("unavailable");
          close();
        });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [enabled, typed, lang]);

  useEffect(() => () => cancelPending(), []);

  function pick(suggestion: AddressSuggestion) {
    cancelPending();
    setTyped(null);
    onFill(suggestion.parts);
    setSuggestions([]);
    setStatus("idle");
    close();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!enabled) return;
    const count = suggestions.length;
    if (event.key === "ArrowDown") {
      if (count === 0) return;
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(0);
      } else setActive((index) => (index + 1) % count);
    } else if (event.key === "ArrowUp") {
      if (count === 0) return;
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(count - 1);
      } else setActive((index) => (index <= 0 ? count - 1 : index - 1));
    } else if (event.key === "Enter") {
      // Only a highlighted suggestion is picked; otherwise Enter submits the step as usual.
      const chosen = open && active >= 0 ? suggestions[active] : undefined;
      if (chosen) {
        event.preventDefault();
        pick(chosen);
      } else close();
    } else if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        close();
      }
    } else if (event.key === "Tab") {
      close();
    }
  }

  const announcement = !enabled
    ? ""
    : status === "unavailable"
      ? t("address.unavailable")
      : status === "done" && typed !== null && typed.trim().length >= MIN_QUERY_LENGTH
        ? suggestions.length === 0
          ? t("address.results.none")
          : tn("address.results", suggestions.length)
        : "";

  const describedBy = [enabled ? hintId : "", error ? errorId : ""].filter(Boolean).join(" ");

  return (
    <fieldset className="address-fields">
      <legend>{t("address.legend")}</legend>
      <div className="opt-in">
        <input
          id="address-suggestions"
          type="checkbox"
          checked={enabled}
          aria-describedby="address-suggestions-note"
          onChange={(event) => {
            const on = event.target.checked;
            setEnabled(on);
            cancelPending();
            setTyped(null);
            setSuggestions([]);
            setStatus("idle");
            close();
          }}
        />
        <label htmlFor="address-suggestions">{t("address.optIn")}</label>
      </div>
      <p id="address-suggestions-note" className="field-hint">
        {t("address.optInNote")}
      </p>

      <div className="field-grid">
        <FormField
          label={t("form.label.street")}
          htmlFor={streetId}
          invalid={Boolean(error)}
          className="combobox"
        >
          {enabled ? (
            <p id={hintId} className="field-hint">
              {t("form.hint.street")}
            </p>
          ) : null}
          {error ? (
            <p id={errorId} className="field-error">
              <span className="sr-only">{t("form.errorPrefix")} </span>
              {error}
            </p>
          ) : null}
          <input
            id={streetId}
            name="street"
            type="text"
            autoComplete="address-line1"
            value={draft.street}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy || undefined}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={enabled && open}
            aria-controls={listId}
            aria-activedescendant={enabled && open && active >= 0 ? optionId(active) : undefined}
            onChange={(event) => {
              const value = event.target.value;
              onChange("street", value);
              if (!enabled) return;
              setTyped(value);
              if (value.trim().length < MIN_QUERY_LENGTH) {
                setSuggestions([]);
                setStatus("idle");
                close();
              }
            }}
            onKeyDown={onKeyDown}
            onBlur={() => {
              close();
              onBlur("street");
            }}
          />
          <ul
            id={listId}
            role="listbox"
            aria-label={t("address.listLabel")}
            className="suggestions"
            hidden={!open}
          >
            {enabled
              ? suggestions.map((suggestion, index) => (
                  <li
                    key={index}
                    id={optionId(index)}
                    role="option"
                    aria-selected={index === active}
                    className={index === active ? "suggestion suggestion-active" : "suggestion"}
                    // Keep focus in the input, so the click picks before blur closes the list.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => pick(suggestion)}
                  >
                    {suggestion.label}
                  </li>
                ))
              : null}
          </ul>
          <p className="sr-only" role="status" aria-live="polite">
            {announcement}
          </p>
        </FormField>

        {OTHER_FIELDS.map(({ field, autoComplete, inputMode }) => (
          <TextField
            key={field}
            name={field}
            label={t(`form.label.${field}`)}
            type="text"
            autoComplete={autoComplete}
            inputMode={inputMode}
            {...(field === "postalCode" ? { hint: t("form.hint.postalCode") } : {})}
            value={draft[field]}
            error={errorFor(field)}
            onChange={(value) => onChange(field, value)}
            onBlur={() => onBlur(field)}
          />
        ))}
      </div>
      <p className="field-hint address-credit">
        {t("address.fairUse")}{" "}
        <a href={OSM_COPYRIGHT} target="_blank" rel="noreferrer">
          {t("address.osmCredit")}
        </a>
      </p>
    </fieldset>
  );
}
