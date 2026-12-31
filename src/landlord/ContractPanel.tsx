import { useId, useState, type ChangeEvent, type FormEvent } from "react";
import { FormField } from "../components/FormField";
import { useI18n } from "../i18n/useI18n";
import { formatDay } from "../lib/dates";
import {
  BUNDESLAENDER,
  CONTRACT_DISCLAIMER,
  CONTRACT_LANGUAGE_NOTICE,
  buildContractSnapshot,
  findMissingAttachments,
  findPropertyAndUnit,
  validateContractInput,
  type ContractMissingField,
} from "./contract";
import type { LandlordRepository } from "./db";
import { validateDocumentFile } from "./files";
import {
  newId,
  type ContractSnapshot,
  type LandlordData,
  type LandlordProfile,
  type Tenancy,
  type TenancyAttachmentSelection,
} from "./schema";

/** APF-28: Landlord profile entered once and reused across rental contracts. */
export function LandlordProfilePanel({
  profile,
  repository,
  onDataChange,
}: {
  profile: LandlordProfile;
  repository: LandlordRepository;
  onDataChange: (data: LandlordData) => void;
}) {
  const { t } = useI18n();
  const uid = useId();
  const [form, setForm] = useState<LandlordProfile>(profile);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const next = await repository.saveLandlordProfile(form);
      onDataChange(next);
      setSaved(true);
    } catch {
      setError(t("landlord.saveError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel landlord-section" aria-labelledby={uid + "-title"}>
      <h2 id={uid + "-title"}>{t("contract.profileTitle")}</h2>
      <p className="field-hint">{t("contract.profileHint")}</p>
      <form className="landlord-form" onSubmit={onSubmit} noValidate>
        <div className="field-grid">
          <FormField label={t("contract.profileName")} htmlFor={uid + "-name"}>
            <input
              id={uid + "-name"}
              value={form.name}
              maxLength={200}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </FormField>
          <FormField label={t("landlord.street")} htmlFor={uid + "-street"}>
            <input
              id={uid + "-street"}
              value={form.street}
              maxLength={200}
              onChange={(e) => setForm({ ...form, street: e.target.value })}
            />
          </FormField>
          <FormField
            className="field-short"
            label={t("landlord.houseNumber")}
            htmlFor={uid + "-nr"}
          >
            <input
              id={uid + "-nr"}
              value={form.houseNumber}
              maxLength={50}
              onChange={(e) => setForm({ ...form, houseNumber: e.target.value })}
            />
          </FormField>
          <FormField
            className="field-short"
            label={t("landlord.postalCode")}
            htmlFor={uid + "-plz"}
          >
            <input
              id={uid + "-plz"}
              value={form.postalCode}
              maxLength={30}
              onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
            />
          </FormField>
          <FormField label={t("landlord.city")} htmlFor={uid + "-city"}>
            <input
              id={uid + "-city"}
              value={form.city}
              maxLength={200}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
            />
          </FormField>
          <FormField label={t("contract.bundesland")} htmlFor={uid + "-state"}>
            <select
              id={uid + "-state"}
              value={form.bundesland}
              onChange={(e) => setForm({ ...form, bundesland: e.target.value })}
            >
              <option value="">{t("contract.bundeslandNone")}</option>
              {BUNDESLAENDER.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={t("contract.profileEmail")} htmlFor={uid + "-email"}>
            <input
              id={uid + "-email"}
              type="email"
              value={form.email}
              maxLength={200}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </FormField>
          <FormField label={t("contract.profilePhone")} htmlFor={uid + "-phone"}>
            <input
              id={uid + "-phone"}
              type="tel"
              value={form.phone}
              maxLength={80}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </FormField>
          <FormField label={t("contract.profileIban")} htmlFor={uid + "-iban"}>
            <input
              id={uid + "-iban"}
              value={form.iban}
              maxLength={60}
              onChange={(e) => setForm({ ...form, iban: e.target.value })}
            />
          </FormField>
          <FormField
            className="field-short"
            label={t("contract.profileBic")}
            htmlFor={uid + "-bic"}
          >
            <input
              id={uid + "-bic"}
              value={form.bic}
              maxLength={30}
              onChange={(e) => setForm({ ...form, bic: e.target.value })}
            />
          </FormField>
          <FormField label={t("contract.profileBank")} htmlFor={uid + "-bank"}>
            <input
              id={uid + "-bank"}
              value={form.bankName}
              maxLength={200}
              onChange={(e) => setForm({ ...form, bankName: e.target.value })}
            />
          </FormField>
        </div>
        {error ? (
          <p className="landlord-error" role="alert">
            {error}
          </p>
        ) : null}
        {saved ? (
          <p className="landlord-status" role="status">
            {t("contract.profileSaved")}
          </p>
        ) : null}
        <div className="landlord-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? t("landlord.saving") : t("contract.profileSave")}
          </button>
        </div>
      </form>
    </section>
  );
}

function missingAttachmentReason(
  reason: "deleted" | "empty_text" | "missing_file" | "empty_inventory",
  t: (key: string) => string,
): string {
  const map = {
    deleted: t("attachments.missing.deleted"),
    empty_text: t("attachments.missing.empty_text"),
    missing_file: t("attachments.missing.missing_file"),
    empty_inventory: t("attachments.missing.empty_inventory"),
  };
  return map[reason];
}

function missingLabel(field: ContractMissingField, t: (key: string) => string): string {
  const map: Record<ContractMissingField, string> = {
    landlordName: t("contract.missing.landlordName"),
    landlordAddress: t("contract.missing.landlordAddress"),
    propertyAddress: t("contract.missing.propertyAddress"),
    tenantName: t("contract.missing.tenantName"),
    startDate: t("contract.missing.startDate"),
    rent: t("contract.missing.rent"),
    deposit: t("contract.missing.deposit"),
  };
  return map[field];
}

function templateTitle(templateId: ContractSnapshot["templateId"], lang: "de" | "en"): string {
  if (templateId === "room") {
    return lang === "de"
      ? "Mietvertrag für ein möbliertes Zimmer"
      : "Rental Contract for a Furnished Room";
  }
  if (templateId === "storage") {
    return lang === "de"
      ? "Mietvertrag für Lager- oder Nutzfläche"
      : "Rental Contract for Storage or Non-Residential Space";
  }
  return lang === "de"
    ? "Wohnraummietvertrag (Wohnung)"
    : "Residential Rental Contract (Whole Apartment)";
}

/** APF-28: Contract preview, printing, retroactive snapshot generation and signed copy upload. */
export function ContractPanel({
  tenancy,
  data,
  repository,
  onDataChange,
  onClose,
}: {
  tenancy: Tenancy;
  data: LandlordData;
  repository: LandlordRepository;
  onDataChange: (data: LandlordData) => void;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const uid = useId();
  const [docLang, setDocLang] = useState<"de" | "en">(lang);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const isFinal = tenancy.status === "final";
  const needsRetroactive = isFinal && tenancy.contractSnapshot === null;
  const located = findPropertyAndUnit(data, tenancy.unitId);

  const propertyAttachments = located
    ? data.propertyAttachments.filter((a) => a.propertyId === located.property.id)
    : [];
  const missingAttachments = isFinal ? [] : findMissingAttachments(data, tenancy);

  function selectionKey(sel: TenancyAttachmentSelection): string {
    return sel.kind === "property" ? `prop:${sel.attachmentId}` : sel.kind;
  }

  function isSelected(sel: TenancyAttachmentSelection): boolean {
    const key = selectionKey(sel);
    return tenancy.selectedAttachments.some((s) => selectionKey(s) === key);
  }

  async function toggleSelection(sel: TenancyAttachmentSelection) {
    if (isFinal) return;
    const key = selectionKey(sel);
    const next = isSelected(sel)
      ? tenancy.selectedAttachments.filter((s) => selectionKey(s) !== key)
      : [...tenancy.selectedAttachments, sel];
    setBusy(true);
    setError(null);
    try {
      onDataChange(await repository.setTenancyAttachments(tenancy.id, next));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("landlord.saveError"));
    } finally {
      setBusy(false);
    }
  }

  async function moveSelection(index: number, direction: -1 | 1) {
    if (isFinal) return;
    const target = index + direction;
    if (target < 0 || target >= tenancy.selectedAttachments.length) return;
    const next = [...tenancy.selectedAttachments];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    setBusy(true);
    setError(null);
    try {
      onDataChange(await repository.setTenancyAttachments(tenancy.id, next));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("landlord.saveError"));
    } finally {
      setBusy(false);
    }
  }

  const missing =
    isFinal && tenancy.contractSnapshot !== null ? [] : validateContractInput(data, tenancy);

  let snapshot: ContractSnapshot | null = tenancy.contractSnapshot;
  if (!snapshot && !needsRetroactive && located) {
    snapshot = buildContractSnapshot(data, tenancy);
  }

  const signedDoc = tenancy.signedContractDocumentId
    ? (data.documents.find((d) => d.id === tenancy.signedContractDocumentId) ?? null)
    : null;

  async function generateRetroactive() {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const next = await repository.generateRetroactiveContractSnapshot(tenancy.id);
      onDataChange(next);
      setStatus(t("contract.retroactiveDone"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("landlord.saveError"));
    } finally {
      setBusy(false);
    }
  }

  async function onUploadSigned(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const validated = await validateDocumentFile(file);
      if (!validated.ok) {
        setError(t("contract.signedUploadInvalid"));
        return;
      }
      const blob = new Blob([validated.bytes.buffer as ArrayBuffer], { type: validated.mimeType });
      const next = await repository.attachSignedContract(
        tenancy.id,
        {
          id: newId(),
          ownerType: "unit",
          ownerId: tenancy.unitId,
          name: file.name,
          mimeType: validated.mimeType,
          sizeBytes: validated.bytes.byteLength,
          category: "contract",
          documentDate: new Date().toISOString().slice(0, 10),
          expiryDate: "",
          isListingPhoto: false,
          photoOrder: 0,
          isCover: false,
          createdAt: new Date().toISOString(),
        },
        blob,
      );
      onDataChange(next);
      setStatus(t("contract.signedUploaded"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("landlord.saveError"));
    } finally {
      setBusy(false);
    }
  }

  async function onDownloadSigned() {
    if (!signedDoc) return;
    const blob = await repository.getDocumentBlob(signedDoc.id);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = signedDoc.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function onRemoveSigned() {
    setBusy(true);
    setError(null);
    try {
      onDataChange(await repository.removeSignedContract(tenancy.id));
      setStatus(t("contract.signedRemoved"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("landlord.saveError"));
    } finally {
      setBusy(false);
    }
  }

  function handlePrint() {
    if (missing.length > 0 || !snapshot) return;
    window.print();
  }

  const clauses = snapshot ? (docLang === "de" ? snapshot.clausesDe : snapshot.clausesEn) : [];

  return (
    <div className="landlord-card contract-panel" aria-labelledby={uid + "-heading"}>
      <div className="contract-header no-print">
        <h4 id={uid + "-heading"}>
          {t("contract.previewTitle")} ({tenancy.tenantName})
        </h4>
        <button type="button" className="btn" onClick={onClose}>
          {t("contract.close")}
        </button>
      </div>

      {needsRetroactive ? (
        <div className="contract-notice no-print">
          <p>{t("contract.retroactiveIntro")}</p>
          <div className="landlord-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void generateRetroactive()}
            >
              {t("contract.retroactiveButton")}
            </button>
          </div>
        </div>
      ) : null}

      {!isFinal ? (
        <div className="contract-notice no-print">
          <h5>{t("attachments.selectTitle")}</h5>
          <p className="field-hint">{t("attachments.selectHint")}</p>
          <div className="landlord-choices">
            <label className="landlord-check">
              <input
                type="checkbox"
                checked={isSelected({ kind: "generated_nebenkosten" })}
                disabled={busy}
                onChange={() => void toggleSelection({ kind: "generated_nebenkosten" })}
              />
              {t("attachments.generatedNebenkosten")}
            </label>
            <label className="landlord-check">
              <input
                type="checkbox"
                checked={isSelected({ kind: "generated_inventory" })}
                disabled={busy}
                onChange={() => void toggleSelection({ kind: "generated_inventory" })}
              />
              {t("attachments.generatedInventory")}
            </label>
            {propertyAttachments.map((att) => (
              <label key={att.id} className="landlord-check">
                <input
                  type="checkbox"
                  checked={isSelected({ kind: "property", attachmentId: att.id })}
                  disabled={busy}
                  onChange={() => void toggleSelection({ kind: "property", attachmentId: att.id })}
                />
                {att.title}
              </label>
            ))}
          </div>
          {tenancy.selectedAttachments.length > 0 ? (
            <ol className="landlord-list">
              {tenancy.selectedAttachments.map((sel, index) => {
                const label =
                  sel.kind === "generated_nebenkosten"
                    ? t("attachments.generatedNebenkosten")
                    : sel.kind === "generated_inventory"
                      ? t("attachments.generatedInventory")
                      : (propertyAttachments.find((a) => a.id === sel.attachmentId)?.title ??
                        sel.attachmentId);
                return (
                  <li key={selectionKey(sel)}>
                    <strong>
                      {t("attachments.itemPrefix")} {index + 1}:
                    </strong>{" "}
                    {label}{" "}
                    <button
                      type="button"
                      className="btn"
                      disabled={busy || index === 0}
                      onClick={() => void moveSelection(index, -1)}
                    >
                      {t("attachments.moveUp")}
                    </button>{" "}
                    <button
                      type="button"
                      className="btn"
                      disabled={busy || index === tenancy.selectedAttachments.length - 1}
                      onClick={() => void moveSelection(index, 1)}
                    >
                      {t("attachments.moveDown")}
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : null}
        </div>
      ) : null}

      {missingAttachments.length > 0 ? (
        <div className="contract-missing no-print" role="alert">
          <p>
            <strong>{t("attachments.missingTitle")}</strong>
          </p>
          <ul>
            {missingAttachments.map((w, idx) => (
              <li key={idx}>
                {w.title}: {missingAttachmentReason(w.reason, t)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {missing.length > 0 ? (
        <div className="contract-missing no-print" role="alert">
          <p>
            <strong>{t("contract.missingTitle")}</strong>
          </p>
          <ul>
            {missing.map((field) => (
              <li key={field}>{missingLabel(field, t)}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {snapshot ? (
        <>
          <div className="landlord-actions no-print">
            <button
              type="button"
              className={docLang === "de" ? "btn btn-primary" : "btn"}
              onClick={() => setDocLang("de")}
            >
              {t("contract.langDe")}
            </button>
            <button
              type="button"
              className={docLang === "en" ? "btn btn-primary" : "btn"}
              onClick={() => setDocLang("en")}
            >
              {t("contract.langEn")}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={missing.length > 0}
              onClick={handlePrint}
            >
              {t("contract.print")}
            </button>
          </div>
          <p className="field-hint no-print">{t("contract.printHint")}</p>

          <article className="print-document print-document-active contract-sheet">
            <p className="contract-disclaimer" role="note">
              <strong>{CONTRACT_DISCLAIMER[docLang]}</strong>
            </p>
            <p className="contract-lang-note">{CONTRACT_LANGUAGE_NOTICE[docLang]}</p>

            <h3>{templateTitle(snapshot.templateId, docLang)}</h3>
            <p className="contract-meta">
              {docLang === "de" ? "Vorlagenversion" : "Template version"}:{" "}
              {snapshot.templateVersion}
              {isFinal
                ? ` | ${docLang === "de" ? "Festgeschrieben am" : "Snapshot date"}: ${formatDay(snapshot.generatedAt.slice(0, 10), docLang)}`
                : ` | ${docLang === "de" ? "Entwurf" : "Draft preview"}`}
              {snapshot.retroactive
                ? ` (${docLang === "de" ? "Nachträglich erzeugt am" : "Generated retroactively on"} ${formatDay(snapshot.generatedAt.slice(0, 10), docLang)})`
                : ""}
            </p>

            <div className="contract-clauses">
              {clauses.map((clause) => (
                <section key={clause.heading} className="contract-clause">
                  <h4>{clause.heading}</h4>
                  {clause.body.split("\n").map((line, index) => (
                    <p key={index}>{line}</p>
                  ))}
                </section>
              ))}
            </div>

            {snapshot.attachments && snapshot.attachments.length > 0 ? (
              <section className="contract-clause">
                <h4>{docLang === "de" ? "Anlagen zum Mietvertrag" : "Contract Attachments"}</h4>
                <ol>
                  {snapshot.attachments.map((att) => (
                    <li key={att.number}>
                      <strong>
                        {docLang === "de" ? `Anlage ${att.number}` : `Attachment ${att.number}`}:{" "}
                        {docLang === "de" ? att.titleDe : att.titleEn}
                      </strong>
                      {att.source === "file" && att.fileName ? ` (${att.fileName})` : ""}
                    </li>
                  ))}
                </ol>
                {snapshot.attachments
                  .filter((att) => (docLang === "de" ? att.bodyDe : att.bodyEn).trim().length > 0)
                  .map((att) => (
                    <div key={"body-" + att.number} className="contract-clause">
                      <h5>
                        {docLang === "de" ? `Anlage ${att.number}` : `Attachment ${att.number}`}:{" "}
                        {docLang === "de" ? att.titleDe : att.titleEn}
                      </h5>
                      {(docLang === "de" ? att.bodyDe : att.bodyEn)
                        .split("\n")
                        .map((line, lineIdx) => (
                          <p key={lineIdx}>{line}</p>
                        ))}
                    </div>
                  ))}
              </section>
            ) : null}

            <div className="contract-signatures">
              <div className="contract-sig-box">
                <p className="contract-sig-line" />
                <p>
                  {docLang === "de"
                    ? "Ort, Datum, Unterschrift Vermieter"
                    : "Place, date, landlord signature"}
                </p>
              </div>
              <div className="contract-sig-box">
                <p className="contract-sig-line" />
                <p>
                  {docLang === "de"
                    ? "Ort, Datum, Unterschrift Mieter"
                    : "Place, date, tenant signature"}
                </p>
              </div>
            </div>

            <p className="contract-disclaimer contract-disclaimer-footer">
              {CONTRACT_DISCLAIMER[docLang]}
            </p>
          </article>
        </>
      ) : null}

      <div className="contract-signed no-print">
        <h5>{t("contract.signedTitle")}</h5>
        <p className="field-hint">{t("contract.signedHint")}</p>
        {signedDoc ? (
          <div className="landlord-actions">
            <span>{signedDoc.name}</span>
            <button type="button" className="btn" onClick={() => void onDownloadSigned()}>
              {t("contract.signedDownload")}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void onRemoveSigned()}
            >
              {t("contract.signedRemove")}
            </button>
          </div>
        ) : null}
        <div className="landlord-actions">
          <FormField label={t("contract.signedUpload")} htmlFor={uid + "-signed"}>
            <input
              id={uid + "-signed"}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              disabled={busy}
              onChange={(e) => void onUploadSigned(e)}
            />
          </FormField>
        </div>
      </div>

      {error ? (
        <p className="landlord-error no-print" role="alert">
          {error}
        </p>
      ) : null}
      {status ? (
        <p className="landlord-status no-print" role="status">
          {status}
        </p>
      ) : null}
    </div>
  );
}
