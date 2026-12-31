import { useState } from "react";
import { useI18n } from "../i18n/useI18n";
import type { LandlordRepository } from "./db";
import { monthlyTotalCents } from "./occupancy";
import { newId, type DepositKind, type LandlordData, type Tenancy, type Unit } from "./schema";

function euros(cents: number | null): string {
  if (cents === null) return "";
  return (cents / 100).toFixed(2).replace(".", ",");
}

function parseEuros(value: string): number | null {
  const trimmed = value.trim().replace(",", ".");
  if (trimmed === "") return null;
  const amount = Number(trimmed);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.round(amount * 100);
}

function blankTenancy(unit: Unit, tenantName: string, applicationId: string | null): Tenancy {
  return {
    id: newId(),
    unitId: unit.id,
    applicationId,
    tenantName,
    startDate: unit.availableFrom || new Date().toISOString().slice(0, 10),
    endDate: "",
    rentCents: unit.kaltmieteCents,
    nebenkostenCents: unit.nebenkostenCents,
    depositKind: unit.depositCents === null ? "none" : "fixed",
    depositCents: unit.depositCents,
    occupants: 1,
    initialCondition: "",
    handoverTime: "",
    returnTime: "",
    paymentDueDay: 3,
    includedNebenkosten: "",
    parkingIncluded: false,
    status: "draft",
    listingReview: false,
  };
}

/** APF-24: tenancy drafts and finalised tenancies for one unit. */
export function TenancyPanel({
  unit,
  data,
  repository,
  onDataChange,
}: {
  unit: Unit;
  data: LandlordData;
  repository: LandlordRepository;
  onDataChange: (data: LandlordData) => void;
}) {
  const { lang } = useI18n();
  const de = lang === "de";
  const text = (en: string, german: string) => (de ? german : en);
  const chosen = data.applications.filter((app) => app.unitId === unit.id && app.chosen);
  const tenancies = data.tenancies.filter((item) => item.unitId === unit.id);
  const today = new Date().toISOString().slice(0, 10);
  const [draft, setDraft] = useState<Tenancy | null>(null);
  const [existingName, setExistingName] = useState("");
  const [error, setError] = useState<string | null>(null);

  function startFromApplication(applicationId: string) {
    const app = chosen.find((item) => item.id === applicationId);
    if (!app) return;
    const name =
      (app.answers.firstName + " " + app.answers.lastName).trim() ||
      text("Chosen applicant", "Ausgewählte Bewerbung");
    setDraft(blankTenancy(unit, name, app.id));
    setError(null);
  }

  function startExisting() {
    const name = existingName.trim();
    if (!name) return;
    setDraft(blankTenancy(unit, name, null));
    setError(null);
  }

  async function save(next: Tenancy) {
    setError(null);
    try {
      onDataChange(await repository.saveTenancy(next));
      setDraft(null);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not save", "Speichern fehlgeschlagen"),
      );
    }
  }

  async function finalise(id: string) {
    setError(null);
    try {
      onDataChange(await repository.finaliseTenancy(id));
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not finalise", "Abschluss fehlgeschlagen"),
      );
    }
  }

  async function end(id: string, endDate: string) {
    setError(null);
    try {
      onDataChange(await repository.endTenancy(id, endDate));
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not save", "Speichern fehlgeschlagen"),
      );
    }
  }

  const current = tenancies.filter(
    (item) => item.status === "final" && (item.endDate === "" || item.endDate >= today),
  );
  const earlier = tenancies.filter(
    (item) => item.status === "final" && item.endDate !== "" && item.endDate < today,
  );
  const drafts = tenancies.filter((item) => item.status === "draft");

  return (
    <section className="landlord-card" aria-labelledby={"tenancies-" + unit.id}>
      <h3 id={"tenancies-" + unit.id}>{text("Tenancies", "Mietverhältnisse")}</h3>
      {chosen.length > 0 ? (
        <label>
          {text("Create from a chosen application", "Aus einer ausgewählten Bewerbung anlegen")}
          <select
            defaultValue=""
            onChange={(event) => {
              if (event.target.value) startFromApplication(event.target.value);
            }}
          >
            <option value="">{text("Choose", "Auswählen")}</option>
            {chosen.map((app) => (
              <option key={app.id} value={app.id}>
                {(app.answers.firstName + " " + app.answers.lastName).trim()}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label>
        {text("Existing tenant", "Bestehender Mieter")}
        <input value={existingName} onChange={(event) => setExistingName(event.target.value)} />
      </label>
      <button type="button" className="btn" onClick={startExisting}>
        {text("Create tenancy draft", "Mietvertragsentwurf anlegen")}
      </button>

      {draft ? (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void save(draft);
          }}
        >
          <label>
            {text("Tenant", "Mieter")}
            <input
              value={draft.tenantName}
              onChange={(event) => setDraft({ ...draft, tenantName: event.target.value })}
            />
          </label>
          <label>
            {text("Start date", "Beginn")}
            <input
              type="date"
              value={draft.startDate}
              onChange={(event) => setDraft({ ...draft, startDate: event.target.value })}
            />
          </label>
          <label>
            {text("End date (optional)", "Ende (optional)")}
            <input
              type="date"
              value={draft.endDate}
              onChange={(event) => setDraft({ ...draft, endDate: event.target.value })}
            />
          </label>
          <label>
            {text("Rent", "Kaltmiete")}
            <input
              value={euros(draft.rentCents)}
              onChange={(event) =>
                setDraft({ ...draft, rentCents: parseEuros(event.target.value) })
              }
            />
          </label>
          <label>
            {text("Nebenkosten", "Nebenkosten")}
            <input
              value={euros(draft.nebenkostenCents)}
              onChange={(event) =>
                setDraft({ ...draft, nebenkostenCents: parseEuros(event.target.value) })
              }
            />
          </label>
          <p>
            {text("Monthly total", "Monatssumme")}:{" "}
            {euros(monthlyTotalCents(draft.rentCents, draft.nebenkostenCents))}
          </p>
          <fieldset>
            <legend>{text("Deposit", "Kaution")}</legend>
            {(["none", "fixed", "agreed"] as DepositKind[]).map((kind) => (
              <label key={kind}>
                <input
                  type="radio"
                  name={"deposit-" + draft.id}
                  checked={draft.depositKind === kind}
                  onChange={() => setDraft({ ...draft, depositKind: kind })}
                />
                {kind === "none"
                  ? text("None", "Keine")
                  : kind === "fixed"
                    ? text("Fixed amount", "Fester Betrag")
                    : text("To be agreed", "Noch zu vereinbaren")}
              </label>
            ))}
          </fieldset>
          {draft.depositKind === "fixed" ? (
            <label>
              {text("Deposit amount", "Kautionsbetrag")}
              <input
                value={euros(draft.depositCents)}
                onChange={(event) =>
                  setDraft({ ...draft, depositCents: parseEuros(event.target.value) })
                }
              />
            </label>
          ) : null}
          <label>
            {text("Occupants", "Bewohner")}
            <input
              type="number"
              min={1}
              value={draft.occupants}
              onChange={(event) =>
                setDraft({ ...draft, occupants: Number(event.target.value) || 1 })
              }
            />
          </label>
          <label>
            {text("Initial condition", "Anfangszustand")}
            <input
              value={draft.initialCondition}
              onChange={(event) => setDraft({ ...draft, initialCondition: event.target.value })}
            />
          </label>
          <label>
            {text("Handover time", "Übergabezeit")}
            <input
              value={draft.handoverTime}
              onChange={(event) => setDraft({ ...draft, handoverTime: event.target.value })}
            />
          </label>
          <label>
            {text("Return time", "Rückgabezeit")}
            <input
              value={draft.returnTime}
              onChange={(event) => setDraft({ ...draft, returnTime: event.target.value })}
            />
          </label>
          <label>
            {text("Payment due day", "Fälligkeitstag")}
            <input
              type="number"
              min={1}
              max={31}
              value={draft.paymentDueDay}
              onChange={(event) =>
                setDraft({ ...draft, paymentDueDay: Number(event.target.value) || 3 })
              }
            />
          </label>
          <label>
            {text("Included Nebenkosten items", "Enthaltene Nebenkosten")}
            <input
              value={draft.includedNebenkosten}
              onChange={(event) => setDraft({ ...draft, includedNebenkosten: event.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={draft.parkingIncluded}
              onChange={(event) => setDraft({ ...draft, parkingIncluded: event.target.checked })}
            />
            {text("Parking included", "Stellplatz enthalten")}
          </label>
          <button type="submit" className="btn btn-primary">
            {text("Save draft", "Entwurf speichern")}
          </button>
        </form>
      ) : null}

      {error ? (
        <p className="landlord-error" role="alert">
          {error}
        </p>
      ) : null}

      <TenancyList
        title={text("Drafts", "Entwürfe")}
        items={drafts}
        onEdit={setDraft}
        onFinalise={finalise}
        onEnd={end}
        text={text}
      />
      <TenancyList
        title={text("Current tenancies", "Aktuelle Mietverhältnisse")}
        items={current}
        onEdit={setDraft}
        onFinalise={finalise}
        onEnd={end}
        text={text}
      />
      <TenancyList
        title={text("Earlier tenancies", "Frühere Mietverhältnisse")}
        items={earlier}
        onEdit={setDraft}
        onFinalise={finalise}
        onEnd={end}
        text={text}
      />
    </section>
  );
}

function TenancyList({
  title,
  items,
  onEdit,
  onFinalise,
  onEnd,
  text,
}: {
  title: string;
  items: Tenancy[];
  onEdit: (tenancy: Tenancy) => void;
  onFinalise: (id: string) => void;
  onEnd: (id: string, endDate: string) => void;
  text: (en: string, german: string) => string;
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <h4>{title}</h4>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            {item.tenantName}, {item.startDate} {text("to", "bis")}{" "}
            {item.endDate || text("open", "offen")}
            {item.listingReview
              ? " · " + text("Check the published listing", "Veröffentlichtes Inserat prüfen")
              : ""}{" "}
            <button type="button" className="btn" onClick={() => onEdit(item)}>
              {text("Edit", "Bearbeiten")}
            </button>
            {item.status === "draft" ? (
              <button type="button" className="btn" onClick={() => onFinalise(item.id)}>
                {text("Finalise", "Abschließen")}
              </button>
            ) : (
              <label>
                {text("End date", "Ende")}
                <input
                  type="date"
                  defaultValue={item.endDate}
                  onBlur={(event) => {
                    if (event.target.value !== item.endDate) onEnd(item.id, event.target.value);
                  }}
                />
              </label>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
