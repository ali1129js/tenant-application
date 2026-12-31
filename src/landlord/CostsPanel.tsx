import { useState } from "react";
import { useI18n } from "../i18n/useI18n";
import type { LandlordRepository } from "./db";
import { buildDraftStatement, COST_CATEGORIES, statementForTenant } from "./costs";
import { newId, type CostBill, type LandlordData, type Property } from "./schema";

function euros(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

export function CostsPanel({
  property,
  data,
  repository,
  onDataChange,
}: {
  property: Property;
  data: LandlordData;
  repository: LandlordRepository;
  onDataChange: (data: LandlordData) => void;
}) {
  const { lang } = useI18n();
  const de = lang === "de";
  const text = (en: string, german: string) => (de ? german : en);
  const bills = data.costBills.filter((bill) => bill.propertyId === property.id);
  const [category, setCategory] = useState(COST_CATEGORIES[0]?.id ?? "water");
  const [amount, setAmount] = useState("");
  const [start, setStart] = useState("2026-01-01");
  const [end, setEnd] = useState("2026-12-31");
  const [receipt, setReceipt] = useState("");
  const [periodStart, setPeriodStart] = useState("2026-01-01");
  const [periodEnd, setPeriodEnd] = useState("2026-12-31");
  const [tenantId, setTenantId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const statement = buildDraftStatement(data, property, periodStart, periodEnd);
  const visible = tenantId ? statementForTenant(statement, tenantId) : statement;
  const receipts = data.documents.filter(
    (doc) => doc.ownerType === "property" && doc.ownerId === property.id,
  );

  async function addBill() {
    const value = Number(amount.replace(",", "."));
    if (!Number.isFinite(value) || value < 0) {
      setError(text("Enter an amount.", "Bitte einen Betrag eingeben."));
      return;
    }
    const bill: CostBill = {
      id: newId(),
      propertyId: property.id,
      category,
      amountCents: Math.round(value * 100),
      periodStart: start,
      periodEnd: end,
      receiptDocumentId: receipt || null,
      heatingManualCents: category === "heating" ? Math.round(value * 100) : null,
    };
    try {
      onDataChange(await repository.saveCostBill(bill));
      setAmount("");
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not save", "Speichern fehlgeschlagen"),
      );
    }
  }

  return (
    <section className="landlord-card" aria-labelledby={"costs-" + property.id}>
      <h3 id={"costs-" + property.id}>{text("Costs", "Kosten")}</h3>
      <label>
        {text("Category", "Kategorie")}
        <select value={category} onChange={(event) => setCategory(event.target.value)}>
          {COST_CATEGORIES.map((item) => (
            <option key={item.id} value={item.id}>
              {de ? item.de : item.en}
            </option>
          ))}
        </select>
      </label>
      <label>
        {text("Amount", "Betrag")}
        <input value={amount} onChange={(event) => setAmount(event.target.value)} />
      </label>
      <label>
        {text("Service period start", "Beginn des Leistungszeitraums")}
        <input type="date" value={start} onChange={(event) => setStart(event.target.value)} />
      </label>
      <label>
        {text("Service period end", "Ende des Leistungszeitraums")}
        <input type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
      </label>
      <label>
        {text("Receipt (optional)", "Beleg (optional)")}
        <select value={receipt} onChange={(event) => setReceipt(event.target.value)}>
          <option value="">{text("None", "Keiner")}</option>
          {receipts.map((doc) => (
            <option key={doc.id} value={doc.id}>
              {doc.name}
            </option>
          ))}
        </select>
      </label>
      {category === "heating" ? (
        <p className="small">
          {text(
            "Heating is entered as a manually allocated amount. Check consumption-based and CO2 rules.",
            "Heizkosten werden hier als manuell verteilter Betrag erfasst. Verbrauchs- und CO2-Regeln bitte prüfen.",
          )}
        </p>
      ) : null}
      <button type="button" className="btn" onClick={() => void addBill()}>
        {text("Save bill", "Rechnung speichern")}
      </button>
      {error ? <p role="alert">{error}</p> : null}
      <ul>
        {bills.map((bill) => (
          <li key={bill.id}>
            {bill.category}: {euros(bill.amountCents)} ({bill.periodStart} {text("to", "bis")}{" "}
            {bill.periodEnd})
          </li>
        ))}
      </ul>

      <h4>{text("Draft statement", "Entwurf der Abrechnung")}</h4>
      <label>
        {text("Billing period start", "Beginn des Abrechnungszeitraums")}
        <input
          type="date"
          value={periodStart}
          onChange={(event) => setPeriodStart(event.target.value)}
        />
      </label>
      <label>
        {text("Billing period end", "Ende des Abrechnungszeitraums")}
        <input
          type="date"
          value={periodEnd}
          onChange={(event) => setPeriodEnd(event.target.value)}
        />
      </label>
      <label>
        {text("Show one tenant", "Einen Mieter anzeigen")}
        <select value={tenantId} onChange={(event) => setTenantId(event.target.value)}>
          <option value="">{text("All, private overview", "Alle, private Übersicht")}</option>
          {statement.lines
            .filter((line) => line.tenancyId)
            .map((line) => (
              <option key={line.tenancyId ?? line.unitId} value={line.tenancyId ?? ""}>
                {line.tenantName}
              </option>
            ))}
        </select>
      </label>
      <div className="print-statement">
        <p>
          {text("Deadline", "Frist")}: {statement.deadline}
        </p>
        <p>
          {text(
            "This is a template, not legal advice.",
            "Dies ist eine Vorlage, keine Rechtsberatung.",
          )}
        </p>
        <p>
          {text("Chargeable costs", "Umlagefähige Kosten")}: {euros(statement.billCents)}
        </p>
        <table>
          <thead>
            <tr>
              <th>{text("Tenant", "Mieter")}</th>
              <th>{text("Share", "Anteil")}</th>
              <th>{text("Advances", "Vorauszahlungen")}</th>
              <th>{text("Balance", "Saldo")}</th>
            </tr>
          </thead>
          <tbody>
            {visible.lines.map((line) => (
              <tr key={(line.tenancyId ?? "owner") + line.unitId}>
                <td>
                  {line.tenantName} ({line.unitName})
                  {line.flatRate
                    ? " · " +
                      text(
                        "Flat rate, no statement required",
                        "Pauschale, keine Abrechnung erforderlich",
                      )
                    : ""}
                </td>
                <td>{euros(line.shareCents)}</td>
                <td>{euros(line.advanceCents)}</td>
                <td>{euros(line.balanceCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn" onClick={() => window.print()}>
        {text("Print draft", "Entwurf drucken")}
      </button>
    </section>
  );
}
