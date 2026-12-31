import { useId, useState, type ChangeEvent, type FormEvent } from "react";
import { FormField } from "../components/FormField";
import { useI18n } from "../i18n/useI18n";
import type { LandlordRepository } from "./db";
import { validateDocumentFile } from "./files";
import {
  ATTACHMENT_TYPES,
  newId,
  type AttachmentType,
  type DocumentRecord,
  type LandlordData,
  type Property,
  type PropertyAttachment,
} from "./schema";

const UTILITY_BILL_TYPES = new Set<AttachmentType>([
  "energy_costs",
  "nebenkosten",
  "water_limescale",
]);

function attachmentTypeLabel(type: AttachmentType, t: (key: string) => string): string {
  const labels: Record<AttachmentType, string> = {
    house_rules: t("attachments.type.house_rules"),
    termination_info: t("attachments.type.termination_info"),
    cleaning: t("attachments.type.cleaning"),
    energy_costs: t("attachments.type.energy_costs"),
    waste_separation: t("attachments.type.waste_separation"),
    water_limescale: t("attachments.type.water_limescale"),
    nebenkosten: t("attachments.type.nebenkosten"),
    comparative_rents: t("attachments.type.comparative_rents"),
    inventory: t("attachments.type.inventory"),
    other: t("attachments.type.general"),
  };
  return labels[type];
}

/** APF-27: Reusable contract attachments at property level (written text or uploaded PDF/image). */
export function AttachmentsPanel({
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
  const { t } = useI18n();
  const uid = useId();
  const items = data.propertyAttachments.filter((a) => a.propertyId === property.id);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [type, setType] = useState<AttachmentType>("house_rules");
  const [title, setTitle] = useState("");
  const [source, setSource] = useState<"text" | "file">("text");
  const [bodyText, setBodyText] = useState("");
  const [pendingFile, setPendingFile] = useState<{ record: DocumentRecord; blob: Blob } | null>(
    null,
  );
  const [existingDocId, setExistingDocId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  function resetForm() {
    setEditingId(null);
    setType("house_rules");
    setTitle("");
    setSource("text");
    setBodyText("");
    setPendingFile(null);
    setExistingDocId(null);
    setError(null);
  }

  function startEdit(att: PropertyAttachment) {
    setEditingId(att.id);
    setType(att.type);
    setTitle(att.title);
    setSource(att.source);
    setBodyText(att.bodyText);
    setPendingFile(null);
    setExistingDocId(att.documentId);
    setError(null);
    setStatus(null);
  }

  async function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    const validated = await validateDocumentFile(file);
    if (!validated.ok) {
      setError(t("attachments.fileInvalid"));
      return;
    }
    const blob = new Blob([validated.bytes.buffer as ArrayBuffer], { type: validated.mimeType });
    setPendingFile({
      record: {
        id: newId(),
        ownerType: "property",
        ownerId: property.id,
        name: file.name,
        mimeType: validated.mimeType,
        sizeBytes: validated.bytes.byteLength,
        category: "contract_attachment",
        documentDate: new Date().toISOString().slice(0, 10),
        expiryDate: "",
        isListingPhoto: false,
        photoOrder: 0,
        isCover: false,
        createdAt: new Date().toISOString(),
      },
      blob,
    });
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^.]+$/, ""));
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError(t("attachments.titleRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const att: PropertyAttachment = {
        id: editingId ?? newId(),
        propertyId: property.id,
        type,
        title: cleanTitle,
        source,
        bodyText: source === "text" ? bodyText.trim() : "",
        documentId: source === "file" ? (pendingFile?.record.id ?? existingDocId) : null,
        updatedAt: new Date().toISOString(),
      };
      const next = await repository.savePropertyAttachment(
        att,
        source === "file" && pendingFile ? pendingFile : undefined,
      );
      onDataChange(next);
      resetForm();
      setStatus(t("attachments.saved"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("landlord.saveError"));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: string) {
    setBusy(true);
    setError(null);
    try {
      onDataChange(await repository.deletePropertyAttachment(id));
      if (editingId === id) resetForm();
      setStatus(t("attachments.deleted"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("landlord.saveError"));
    } finally {
      setBusy(false);
    }
  }

  const showRedactReminder = source === "file" && UTILITY_BILL_TYPES.has(type);

  return (
    <section className="landlord-section" aria-labelledby={uid + "-title"}>
      <h3 id={uid + "-title"}>{t("attachments.title")}</h3>
      <p className="field-hint">{t("attachments.hint")}</p>

      <form className="landlord-card landlord-form" onSubmit={onSubmit} noValidate>
        <div className="field-grid">
          <FormField label={t("attachments.typeLabel")} htmlFor={uid + "-type"}>
            <select
              id={uid + "-type"}
              value={type}
              onChange={(e) => setType(e.target.value as AttachmentType)}
            >
              {ATTACHMENT_TYPES.map((attType) => (
                <option key={attType} value={attType}>
                  {attachmentTypeLabel(attType, t)}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={t("attachments.nameLabel")} htmlFor={uid + "-name"}>
            <input
              id={uid + "-name"}
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
            />
          </FormField>
          <FormField label={t("attachments.sourceLabel")} htmlFor={uid + "-source"}>
            <select
              id={uid + "-source"}
              value={source}
              onChange={(e) => setSource(e.target.value as "text" | "file")}
            >
              <option value="text">{t("attachments.sourceText")}</option>
              <option value="file">{t("attachments.sourceFile")}</option>
            </select>
          </FormField>
        </div>

        {source === "text" ? (
          <FormField
            className="field-wide"
            label={t("attachments.bodyLabel")}
            htmlFor={uid + "-body"}
          >
            <textarea
              id={uid + "-body"}
              rows={4}
              maxLength={20000}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
            />
          </FormField>
        ) : (
          <>
            <FormField label={t("attachments.fileLabel")} htmlFor={uid + "-file"}>
              <input
                id={uid + "-file"}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={(e) => void onFileChange(e)}
              />
            </FormField>
            {pendingFile ? (
              <p className="field-hint">
                {t("attachments.fileReady")}: {pendingFile.record.name}
              </p>
            ) : null}
            {showRedactReminder ? (
              <p className="contract-notice" role="note">
                {t("attachments.redactReminder")}
              </p>
            ) : null}
          </>
        )}

        {error ? (
          <p className="landlord-error" role="alert">
            {error}
          </p>
        ) : null}
        {status ? (
          <p className="landlord-status" role="status">
            {status}
          </p>
        ) : null}

        <div className="landlord-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {editingId ? t("attachments.update") : t("attachments.add")}
          </button>
          {editingId ? (
            <button type="button" className="btn" onClick={resetForm}>
              {t("landlord.cancel")}
            </button>
          ) : null}
        </div>
      </form>

      {items.length === 0 ? (
        <p className="landlord-empty">{t("attachments.empty")}</p>
      ) : (
        <div className="landlord-card">
          <ul className="landlord-list">
            {items.map((att) => {
              const doc = att.documentId
                ? data.documents.find((d) => d.id === att.documentId)
                : null;
              return (
                <li key={att.id}>
                  <strong>{att.title}</strong> ({attachmentTypeLabel(att.type, t)}
                  {att.source === "file"
                    ? `, ${doc ? doc.name : t("attachments.noFile")}`
                    : `, ${t("attachments.sourceText")}`}
                  ){" "}
                  <button type="button" className="btn" onClick={() => startEdit(att)}>
                    {t("landlord.edit")}
                  </button>{" "}
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => void onDelete(att.id)}
                  >
                    {t("attachments.delete")}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
