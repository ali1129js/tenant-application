import { formatDay } from "../lib/dates";
import { useId, useRef, useState, type ChangeEvent } from "react";
import { useI18n } from "../i18n/useI18n";
import type { LandlordRepository } from "./db";
import {
  formatFileSize,
  isQuotaError,
  stripImageMetadata,
  validateDocumentFile,
  type FileValidationError,
} from "./files";
import {
  DOCUMENT_CATEGORIES,
  documentsForOwner,
  listingPhotosForOwner,
  newId,
  type DocumentCategory,
  type DocumentOwnerType,
  type DocumentRecord,
  type LandlordData,
} from "./schema";
import { FormField } from "../components/FormField";

export interface DocumentsPanelProps {
  ownerType: DocumentOwnerType;
  ownerId: string;
  ownerName: string;
  documents: DocumentRecord[];
  repository: LandlordRepository;
  onDataChange: (data: LandlordData) => void;
}

const CATEGORY_KEY: Record<DocumentCategory, string> = {
  contract_attachment: "docs.cat.contract_attachment",
  inventory: "docs.cat.inventory",
  contract: "docs.cat.contract",
  nebenkosten: "docs.cat.nebenkosten",
  photo: "docs.cat.photo",
  certificate: "docs.cat.certificate",
  other: "docs.cat.general",
};

export function DocumentsPanel({
  ownerType,
  ownerId,
  ownerName,
  documents,
  repository,
  onDataChange,
}: DocumentsPanelProps) {
  const { t, lang } = useI18n();
  const uid = useId();
  const fileRef = useRef<HTMLInputElement>(null);

  const [category, setCategory] = useState<DocumentCategory>("contract_attachment");
  const [documentDate, setDocumentDate] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [markAsPhoto, setMarkAsPhoto] = useState(false);
  const [filter, setFilter] = useState<DocumentCategory | "all">("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Strict owner isolation: never inherits documents from parent apartment or child rooms.
  const ownerDocs = documentsForOwner({ documents }, ownerType, ownerId);
  const listingPhotos = listingPhotosForOwner({ documents }, ownerType, ownerId);
  const visibleDocs = filter === "all" ? ownerDocs : ownerDocs.filter((d) => d.category === filter);

  function validationMessage(reason: FileValidationError): string {
    if (reason === "oversized") return t("docs.errorOversized");
    if (reason === "mismatched") return t("docs.errorMismatched");
    if (reason === "empty") return t("docs.errorEmpty");
    return t("docs.errorUnsupported");
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;

    setError(null);
    setBusy(true);
    try {
      const checked = await validateDocumentFile(file);
      if (!checked.ok) {
        setError(validationMessage(checked.reason));
        return;
      }

      const isImage = checked.mimeType === "image/jpeg" || checked.mimeType === "image/png";
      const asListingPhoto = isImage && markAsPhoto;
      const storedBlob = asListingPhoto
        ? await stripImageMetadata(checked.bytes, checked.mimeType as "image/jpeg" | "image/png")
        : new Blob([new Uint8Array(checked.bytes)], { type: checked.mimeType });

      const record: DocumentRecord = {
        id: newId(),
        ownerType,
        ownerId,
        name: file.name.slice(0, 200) || "document",
        mimeType: checked.mimeType,
        sizeBytes: storedBlob.size,
        category,
        documentDate,
        expiryDate,
        isListingPhoto: asListingPhoto,
        photoOrder: 0,
        isCover: false,
        createdAt: new Date().toISOString(),
      };

      const next = await repository.addDocument(record, storedBlob);
      onDataChange(next);
      setDocumentDate("");
      setExpiryDate("");
      setMarkAsPhoto(false);
    } catch (err) {
      setError(isQuotaError(err) ? t("docs.errorQuota") : t("docs.errorSave"));
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenOrDownload(doc: DocumentRecord, mode: "open" | "download") {
    setError(null);
    try {
      const blob = await repository.getDocumentBlob(doc.id);
      if (!blob) {
        setError(t("docs.errorMissing"));
        return;
      }
      const url = URL.createObjectURL(blob);
      if (mode === "open") {
        window.open(url, "_blank", "noopener,noreferrer");
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = doc.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setError(t("docs.errorMissing"));
    }
  }

  async function handleToggleListingPhoto(doc: DocumentRecord) {
    if (doc.mimeType === "application/pdf" || busy) return;
    setError(null);
    setBusy(true);
    try {
      let replacement: Blob | undefined;
      if (!doc.isListingPhoto) {
        const existing = await repository.getDocumentBlob(doc.id);
        if (existing) {
          const bytes = new Uint8Array(await existing.arrayBuffer());
          replacement = await stripImageMetadata(bytes, doc.mimeType);
        }
      }
      const next = await repository.updateDocument(
        doc.id,
        { isListingPhoto: !doc.isListingPhoto, isCover: !doc.isListingPhoto ? doc.isCover : false },
        replacement,
      );
      onDataChange(next);
    } catch (err) {
      setError(isQuotaError(err) ? t("docs.errorQuota") : t("docs.errorSave"));
    } finally {
      setBusy(false);
    }
  }

  async function handleSetCover(doc: DocumentRecord) {
    if (!doc.isListingPhoto || busy) return;
    setError(null);
    setBusy(true);
    try {
      const next = await repository.updateDocument(doc.id, { isCover: true });
      onDataChange(next);
    } catch {
      setError(t("docs.errorSave"));
    } finally {
      setBusy(false);
    }
  }

  async function handleReorder(doc: DocumentRecord, direction: "up" | "down") {
    if (!doc.isListingPhoto || busy) return;
    setError(null);
    setBusy(true);
    try {
      const next = await repository.reorderListingPhoto(ownerType, ownerId, doc.id, direction);
      onDataChange(next);
    } catch {
      setError(t("docs.errorSave"));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(doc: DocumentRecord) {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const next = await repository.deleteDocument(doc.id);
      onDataChange(next);
      setConfirmDeleteId(null);
    } catch {
      setError(t("docs.errorSave"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="panel landlord-section"
      aria-labelledby={uid + "-title"}
      data-testid={`docs-panel-${ownerType}-${ownerId}`}
    >
      <h3 id={uid + "-title"}>{t("docs.title", { name: ownerName })}</h3>
      <p className="field-hint landlord-note" role="note">
        {t("docs.fictionalNotice")}
      </p>

      <div className="field-grid">
        <FormField label={t("docs.category")} htmlFor={uid + "-cat"}>
          <select
            id={uid + "-cat"}
            value={category}
            onChange={(e) => setCategory(e.target.value as DocumentCategory)}
          >
            {DOCUMENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(CATEGORY_KEY[c] as Parameters<typeof t>[0])}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label={t("docs.date")} htmlFor={uid + "-date"}>
          <input
            id={uid + "-date"}
            type="date"
            value={documentDate}
            onChange={(e) => setDocumentDate(e.target.value)}
          />
        </FormField>
        <FormField label={t("docs.expiry")} htmlFor={uid + "-exp"}>
          <input
            id={uid + "-exp"}
            type="date"
            value={expiryDate}
            onChange={(e) => setExpiryDate(e.target.value)}
          />
        </FormField>
      </div>

      <label className="landlord-check">
        <input
          type="checkbox"
          checked={markAsPhoto}
          onChange={(e) => setMarkAsPhoto(e.target.checked)}
        />
        {t("docs.markListingPhoto")}
      </label>

      <div className="landlord-actions">
        <label className="btn btn-primary" htmlFor={uid + "-file"}>
          {busy ? t("landlord.saving") : t("docs.uploadButton")}
        </label>
        <input
          ref={fileRef}
          id={uid + "-file"}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          disabled={busy}
          style={{
            position: "absolute",
            width: 1,
            height: 1,
            overflow: "hidden",
            clipPath: "inset(50%)",
          }}
          onChange={(e) => void handleFileChange(e)}
        />
        <span className="field-hint">{t("docs.allowedTypes")}</span>
      </div>

      {error ? (
        <p className="landlord-error" role="alert">
          {error}
        </p>
      ) : null}

      <FormField
        className="documents-filter"
        label={t("docs.filterLabel")}
        htmlFor={uid + "-filter"}
      >
        <select
          id={uid + "-filter"}
          value={filter}
          onChange={(e) => setFilter(e.target.value as DocumentCategory | "all")}
        >
          <option value="all">{t("docs.filterAll")}</option>
          {DOCUMENT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(CATEGORY_KEY[c] as Parameters<typeof t>[0])}
            </option>
          ))}
        </select>
      </FormField>

      {listingPhotos.length > 0 ? (
        <div className="stack" data-testid={`listing-photos-${ownerId}`}>
          <strong>{t("docs.listingPhotosHeading", { count: listingPhotos.length })}</strong>
          <ol className="landlord-rooms">
            {listingPhotos.map((photo, idx) => (
              <li key={photo.id} className="landlord-unit-row">
                <span>
                  {photo.name}{" "}
                  {photo.isCover ? (
                    <span className="landlord-badge">{t("docs.coverBadge")}</span>
                  ) : null}
                </span>
                <span className="landlord-actions">
                  {!photo.isCover ? (
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={busy}
                      onClick={() => void handleSetCover(photo)}
                    >
                      {t("docs.setCover")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={busy || idx === 0}
                    onClick={() => void handleReorder(photo, "up")}
                  >
                    {t("docs.moveUp")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={busy || idx === listingPhotos.length - 1}
                    onClick={() => void handleReorder(photo, "down")}
                  >
                    {t("docs.moveDown")}
                  </button>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {visibleDocs.length === 0 ? (
        <p className="landlord-empty">{t("docs.empty")}</p>
      ) : (
        <ul className="landlord-units" data-testid={`docs-list-${ownerId}`}>
          {visibleDocs.map((doc) => {
            const isImage = doc.mimeType === "image/jpeg" || doc.mimeType === "image/png";
            return (
              <li key={doc.id} className="landlord-unit">
                <div className="landlord-unit-row">
                  <div>
                    <strong>{doc.name}</strong>{" "}
                    <span className="landlord-badge">
                      {t(CATEGORY_KEY[doc.category] as Parameters<typeof t>[0])}
                    </span>{" "}
                    <span className="landlord-badge">
                      {doc.isListingPhoto ? t("docs.listingPhotoBadge") : t("docs.privateBadge")}
                    </span>
                    {doc.isCover ? (
                      <>
                        {" "}
                        <span className="landlord-badge">{t("docs.coverBadge")}</span>
                      </>
                    ) : null}
                    <p className="landlord-details">
                      {formatFileSize(doc.sizeBytes)}
                      {doc.documentDate ? ` · ${formatDay(doc.documentDate, lang)}` : ""}
                      {doc.expiryDate
                        ? ` · ${t("docs.expiresPrefix")} ${formatDay(doc.expiryDate, lang)}`
                        : ""}
                    </p>
                  </div>
                  <div className="landlord-actions">
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => void handleOpenOrDownload(doc, "open")}
                    >
                      {t("docs.open")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => void handleOpenOrDownload(doc, "download")}
                    >
                      {t("docs.download")}
                    </button>
                    {isImage ? (
                      <button
                        type="button"
                        className="btn btn-small"
                        disabled={busy}
                        onClick={() => void handleToggleListingPhoto(doc)}
                      >
                        {doc.isListingPhoto ? t("docs.makePrivate") : t("docs.makeListingPhoto")}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={busy}
                      onClick={() => setConfirmDeleteId(doc.id)}
                    >
                      {t("docs.delete")}
                    </button>
                  </div>
                </div>
                {confirmDeleteId === doc.id ? (
                  <div className="unit-confirm" role="group">
                    <p>{t("docs.confirmDelete", { name: doc.name })}</p>
                    <div className="landlord-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        disabled={busy}
                        onClick={() => void handleDelete(doc)}
                      >
                        {t("docs.confirmDeleteYes")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        {t("landlord.cancel")}
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
