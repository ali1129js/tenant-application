import { formatDay } from "../lib/dates";
import { useState } from "react";
import { useI18n } from "../i18n/useI18n";
import type { LandlordRepository } from "./db";
import { monthlyTotalCents } from "./occupancy";
import {
  CONTRACT_TEMPLATE_IDS,
  newId,
  type ContractTemplateId,
  type DepositKind,
  type LandlordData,
  type Tenancy,
  type Unit,
} from "./schema";
import { defaultTemplateForUnit, findMissingAttachments } from "./contract";
import { ContractPanel } from "./ContractPanel";
import { FormField } from "../components/FormField";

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

function blankTenancy(
  unit: Unit,
  tenantName: string,
  applicationId: string | null,
  contact: { address?: string; email?: string; phone?: string } = {},
): Tenancy {
  return {
    id: newId(),
    unitId: unit.id,
    applicationId,
    tenantName,
    tenantAddress: contact.address ?? "",
    tenantEmail: contact.email ?? "",
    tenantPhone: contact.phone ?? "",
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
    contractTemplate: defaultTemplateForUnit(unit),
    individualAgreements: "",
    selectedAttachments: [],
    contractSnapshot: null,
    signedContractDocumentId: null,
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
  const [contractTenancyId, setContractTenancyId] = useState<string | null>(null);
  const [existingName, setExistingName] = useState("");
  const [error, setError] = useState<string | null>(null);

  function startFromApplication(applicationId: string) {
    const app = chosen.find((item) => item.id === applicationId);
    if (!app) return;
    const name =
      (app.answers.firstName + " " + app.answers.lastName).trim() ||
      text("Chosen applicant", "Ausgewählte Bewerbung");
    const streetLine = [app.answers.street, app.answers.houseNumber].filter(Boolean).join(" ");
    const cityLine = [app.answers.postalCode, app.answers.city].filter(Boolean).join(" ");
    const address = [streetLine, cityLine].filter(Boolean).join(", ");
    setDraft(
      blankTenancy(unit, name, app.id, {
        address,
        email: app.answers.email,
        phone: app.answers.phone,
      }),
    );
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
    <section className="panel landlord-section" aria-labelledby={"tenancies-" + unit.id}>
      <h3 id={"tenancies-" + unit.id}>{text("Tenancies", "Mietverhältnisse")}</h3>
      <div className="landlord-card">
        <h4>{text("New tenancy", "Neues Mietverhältnis")}</h4>
        <div className="field-grid">
          {chosen.length > 0 ? (
            <FormField
              label={text(
                "Create from a chosen application",
                "Aus einer ausgewählten Bewerbung anlegen",
              )}
            >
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
            </FormField>
          ) : null}
          <FormField label={text("Existing tenant", "Bestehender Mieter")}>
            <input value={existingName} onChange={(event) => setExistingName(event.target.value)} />
          </FormField>
        </div>
        <div className="landlord-actions">
          <button type="button" className="btn btn-primary" onClick={startExisting}>
            {text("Create tenancy draft", "Mietvertragsentwurf anlegen")}
          </button>
        </div>
      </div>
      {draft ? (
        <form
          className="landlord-card landlord-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save(draft);
          }}
        >
          <div className="field-grid">
            <FormField label={text("Tenant", "Mieter")}>
              <input
                value={draft.tenantName}
                onChange={(event) => setDraft({ ...draft, tenantName: event.target.value })}
              />
            </FormField>
            <FormField label={text("Start date", "Beginn")}>
              <input
                type="date"
                value={draft.startDate}
                onChange={(event) => setDraft({ ...draft, startDate: event.target.value })}
              />
            </FormField>
            <FormField label={text("End date (optional)", "Ende (optional)")}>
              <input
                type="date"
                value={draft.endDate}
                onChange={(event) => setDraft({ ...draft, endDate: event.target.value })}
              />
            </FormField>
            <FormField className="field-short" label={text("Rent", "Kaltmiete")}>
              <input
                value={euros(draft.rentCents)}
                onChange={(event) =>
                  setDraft({ ...draft, rentCents: parseEuros(event.target.value) })
                }
              />
            </FormField>
            <FormField className="field-short" label={text("Nebenkosten", "Nebenkosten")}>
              <input
                value={euros(draft.nebenkostenCents)}
                onChange={(event) =>
                  setDraft({ ...draft, nebenkostenCents: parseEuros(event.target.value) })
                }
              />
            </FormField>
          </div>
          <p>
            {text("Monthly total", "Monatssumme")}:{" "}
            {euros(monthlyTotalCents(draft.rentCents, draft.nebenkostenCents))}
          </p>
          <fieldset className="landlord-choices">
            <legend>{text("Deposit", "Kaution")}</legend>
            {(["none", "fixed", "agreed"] as DepositKind[]).map((kind) => (
              <label key={kind} className="landlord-check">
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
          <div className="field-grid">
            {draft.depositKind === "fixed" ? (
              <FormField className="field-short" label={text("Deposit amount", "Kautionsbetrag")}>
                <input
                  value={euros(draft.depositCents)}
                  onChange={(event) =>
                    setDraft({ ...draft, depositCents: parseEuros(event.target.value) })
                  }
                />
              </FormField>
            ) : null}
            <FormField label={text("Occupants", "Bewohner")}>
              <input
                type="number"
                min={1}
                value={draft.occupants}
                onChange={(event) =>
                  setDraft({ ...draft, occupants: Number(event.target.value) || 1 })
                }
              />
            </FormField>
            <FormField label={text("Initial condition", "Anfangszustand")}>
              <input
                value={draft.initialCondition}
                onChange={(event) => setDraft({ ...draft, initialCondition: event.target.value })}
              />
            </FormField>
            <FormField className="field-short" label={text("Handover time", "Übergabezeit")}>
              <input
                value={draft.handoverTime}
                onChange={(event) => setDraft({ ...draft, handoverTime: event.target.value })}
              />
            </FormField>
            <FormField className="field-short" label={text("Return time", "Rückgabezeit")}>
              <input
                value={draft.returnTime}
                onChange={(event) => setDraft({ ...draft, returnTime: event.target.value })}
              />
            </FormField>
            <FormField label={text("Payment due day", "Fälligkeitstag")}>
              <input
                type="number"
                min={1}
                max={31}
                value={draft.paymentDueDay}
                onChange={(event) =>
                  setDraft({ ...draft, paymentDueDay: Number(event.target.value) || 3 })
                }
              />
            </FormField>
            <FormField label={text("Included Nebenkosten items", "Enthaltene Nebenkosten")}>
              <input
                value={draft.includedNebenkosten}
                onChange={(event) =>
                  setDraft({ ...draft, includedNebenkosten: event.target.value })
                }
              />
            </FormField>
            <FormField label={text("Contract template", "Vertragsvorlage")}>
              <select
                value={draft.contractTemplate ?? defaultTemplateForUnit(unit)}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    contractTemplate: event.target.value as ContractTemplateId,
                  })
                }
              >
                {CONTRACT_TEMPLATE_IDS.map((tplId) => (
                  <option key={tplId} value={tplId}>
                    {tplId === "apartment"
                      ? text("Whole apartment", "Ganze Wohnung")
                      : tplId === "room"
                        ? text("Furnished room", "Möbliertes Zimmer")
                        : text("Storage / non-residential", "Lager / Nutzfläche")}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={text("Tenant address (optional)", "Anschrift Mieter (optional)")}>
              <input
                value={draft.tenantAddress}
                onChange={(event) => setDraft({ ...draft, tenantAddress: event.target.value })}
              />
            </FormField>
            <FormField label={text("Tenant email (optional)", "E-Mail Mieter (optional)")}>
              <input
                type="email"
                value={draft.tenantEmail}
                onChange={(event) => setDraft({ ...draft, tenantEmail: event.target.value })}
              />
            </FormField>
            <FormField label={text("Tenant phone (optional)", "Telefon Mieter (optional)")}>
              <input
                type="tel"
                value={draft.tenantPhone}
                onChange={(event) => setDraft({ ...draft, tenantPhone: event.target.value })}
              />
            </FormField>
          </div>
          <FormField
            className="field-wide"
            label={text(
              "Individual agreements (optional)",
              "Individuelle Vereinbarungen (optional)",
            )}
          >
            <textarea
              rows={3}
              value={draft.individualAgreements}
              onChange={(event) => setDraft({ ...draft, individualAgreements: event.target.value })}
            />
          </FormField>
          <label className="landlord-check">
            <input
              type="checkbox"
              checked={draft.parkingIncluded}
              onChange={(event) => setDraft({ ...draft, parkingIncluded: event.target.checked })}
            />
            {text("Parking included", "Stellplatz enthalten")}
          </label>
          <div className="landlord-actions">
            <button type="submit" className="btn btn-primary">
              {text("Save draft", "Entwurf speichern")}
            </button>
          </div>
        </form>
      ) : null}

      {error ? (
        <p className="landlord-error" role="alert">
          {error}
        </p>
      ) : null}

      {tenancies.length === 0 ? (
        <p className="landlord-empty">
          {text("No tenancies yet.", "Noch keine Mietverhältnisse.")}
        </p>
      ) : null}
      <TenancyList
        title={text("Drafts", "Entwürfe")}
        data={data}
        items={drafts}
        onEdit={setDraft}
        onContract={setContractTenancyId}
        onFinalise={finalise}
        onEnd={end}
        text={text}
      />
      <TenancyList
        title={text("Current tenancies", "Aktuelle Mietverhältnisse")}
        data={data}
        items={current}
        onEdit={setDraft}
        onContract={setContractTenancyId}
        onFinalise={finalise}
        onEnd={end}
        text={text}
      />
      <TenancyList
        title={text("Earlier tenancies", "Frühere Mietverhältnisse")}
        data={data}
        items={earlier}
        onEdit={setDraft}
        onContract={setContractTenancyId}
        onFinalise={finalise}
        onEnd={end}
        text={text}
      />
      {contractTenancyId
        ? (() => {
            const selected = tenancies.find((item) => item.id === contractTenancyId);
            return selected ? (
              <ContractPanel
                tenancy={selected}
                data={data}
                repository={repository}
                onDataChange={onDataChange}
                onClose={() => setContractTenancyId(null)}
              />
            ) : null;
          })()
        : null}
    </section>
  );
}

function TenancyList({
  title,
  data,
  items,
  onEdit,
  onContract,
  onFinalise,
  onEnd,
  text,
}: {
  title: string;
  data: LandlordData;
  items: Tenancy[];
  onEdit: (tenancy: Tenancy) => void;
  onContract: (id: string) => void;
  onFinalise: (id: string) => void;
  onEnd: (id: string, endDate: string) => void;
  text: (en: string, german: string) => string;
}) {
  const { lang } = useI18n();
  if (items.length === 0) return null;
  return (
    <div className="landlord-card">
      <h4>{title}</h4>
      <ul className="landlord-list landlord-tenancies">
        {items.map((item) => (
          <li key={item.id}>
            {item.tenantName}, {formatDay(item.startDate, lang)} {text("to", "bis")}{" "}
            {item.endDate ? formatDay(item.endDate, lang) : text("open", "offen")}
            {item.listingReview
              ? " · " + text("Check the published listing", "Veröffentlichtes Inserat prüfen")
              : ""}{" "}
            <button type="button" className="btn" onClick={() => onEdit(item)}>
              {text("Edit", "Bearbeiten")}
            </button>
            <button type="button" className="btn" onClick={() => onContract(item.id)}>
              {text("Contract", "Vertrag")}
            </button>
            {item.status === "draft" ? (
              <>
                {findMissingAttachments(data, item).length > 0 ? (
                  <span className="field-error" role="alert">
                    {text("Missing selected attachment(s)", "Ausgewählte Anlage(n) fehlen")}
                  </span>
                ) : null}
                <button type="button" className="btn" onClick={() => onFinalise(item.id)}>
                  {text("Finalise", "Abschließen")}
                </button>
              </>
            ) : (
              <FormField label={text("End date", "Ende")}>
                <input
                  type="date"
                  defaultValue={item.endDate}
                  onBlur={(event) => {
                    if (event.target.value !== item.endDate) onEnd(item.id, event.target.value);
                  }}
                />
              </FormField>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
