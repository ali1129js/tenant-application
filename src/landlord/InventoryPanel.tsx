import { useId, useState, type ChangeEvent, type FormEvent } from "react";
import { FormField } from "../components/FormField";
import { useI18n } from "../i18n/useI18n";
import type { LandlordRepository } from "./db";
import { validateDocumentFile } from "./files";
import {
  newId,
  type DocumentRecord,
  type InventoryItem,
  type LandlordData,
  type Property,
  type Unit,
} from "./schema";

/** APF-27: Inventory items for a unit or shared area with optional private photo. */
export function InventoryPanel({
  property,
  unit,
  data,
  repository,
  onDataChange,
}: {
  property: Property;
  unit?: Unit;
  data: LandlordData;
  repository: LandlordRepository;
  onDataChange: (data: LandlordData) => void;
}) {
  const { t } = useI18n();
  const uid = useId();
  const defaultScope: "unit" | "shared" = unit ? "unit" : "shared";

  const [scope, setScope] = useState<"unit" | "shared">(defaultScope);
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [condition, setCondition] = useState("");
  const [pendingPhoto, setPendingPhoto] = useState<{ record: DocumentRecord; blob: Blob } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const visibleItems = data.inventoryItems.filter((item) => {
    if (item.propertyId !== property.id) return false;
    if (!unit) return item.scope === "shared" && item.unitId === null;
    return (
      item.unitId === unit.id ||
      (item.scope === "shared" && (item.unitId === null || item.unitId === unit.parentId))
    );
  });

  async function onPhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    const validated = await validateDocumentFile(file);
    if (!validated.ok || validated.mimeType === "application/pdf") {
      setError(t("inventory.photoInvalid"));
      return;
    }
    const blob = new Blob([validated.bytes.buffer as ArrayBuffer], { type: validated.mimeType });
    setPendingPhoto({
      record: {
        id: newId(),
        ownerType: unit ? "unit" : "property",
        ownerId: unit ? unit.id : property.id,
        name: file.name,
        mimeType: validated.mimeType,
        sizeBytes: validated.bytes.byteLength,
        category: "inventory",
        documentDate: new Date().toISOString().slice(0, 10),
        expiryDate: "",
        isListingPhoto: false,
        photoOrder: 0,
        isCover: false,
        createdAt: new Date().toISOString(),
      },
      blob,
    });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanName = name.trim();
    const qty = Number.parseInt(quantity, 10);
    if (!cleanName || !Number.isInteger(qty) || qty < 1) {
      setError(t("inventory.required"));
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const effectiveScope = unit ? scope : "shared";
      const item: InventoryItem = {
        id: newId(),
        propertyId: property.id,
        unitId: unit ? (effectiveScope === "unit" ? unit.id : (unit.parentId ?? unit.id)) : null,
        scope: effectiveScope,
        name: cleanName,
        quantity: qty,
        condition: condition.trim(),
        photoDocumentId: pendingPhoto?.record.id ?? null,
      };
      onDataChange(await repository.saveInventoryItem(item, pendingPhoto ?? undefined));
      setName("");
      setQuantity("1");
      setCondition("");
      setPendingPhoto(null);
      setStatus(t("inventory.saved"));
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
      onDataChange(await repository.deleteInventoryItem(id));
      setStatus(t("inventory.deleted"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("landlord.saveError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={unit ? "panel landlord-section" : "landlord-section"}
      aria-labelledby={uid + "-title"}
    >
      <h3 id={uid + "-title"}>{unit ? t("inventory.unitTitle") : t("inventory.sharedTitle")}</h3>
      <p className="field-hint">{t("inventory.hint")}</p>

      <form className="landlord-card landlord-form" onSubmit={onSubmit} noValidate>
        <div className="field-grid">
          <FormField label={t("inventory.nameLabel")} htmlFor={uid + "-name"}>
            <input
              id={uid + "-name"}
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          <FormField className="field-short" label={t("inventory.qtyLabel")} htmlFor={uid + "-qty"}>
            <input
              id={uid + "-qty"}
              type="number"
              min={1}
              max={999}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </FormField>
          <FormField label={t("inventory.conditionLabel")} htmlFor={uid + "-cond"}>
            <input
              id={uid + "-cond"}
              value={condition}
              maxLength={500}
              onChange={(e) => setCondition(e.target.value)}
            />
          </FormField>
          {unit ? (
            <FormField label={t("inventory.scopeLabel")} htmlFor={uid + "-scope"}>
              <select
                id={uid + "-scope"}
                value={scope}
                onChange={(e) => setScope(e.target.value as "unit" | "shared")}
              >
                <option value="unit">{t("inventory.scopeUnit")}</option>
                <option value="shared">{t("inventory.scopeShared")}</option>
              </select>
            </FormField>
          ) : null}
          <FormField label={t("inventory.photoLabel")} htmlFor={uid + "-photo"}>
            <input
              id={uid + "-photo"}
              type="file"
              accept=".jpg,.jpeg,.png,image/jpeg,image/png"
              onChange={(e) => void onPhotoChange(e)}
            />
          </FormField>
        </div>

        {pendingPhoto ? (
          <p className="field-hint">
            {t("inventory.photoReady")}: {pendingPhoto.record.name}
          </p>
        ) : null}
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
            {t("inventory.add")}
          </button>
        </div>
      </form>

      {visibleItems.length === 0 ? (
        <p className="landlord-empty">{t("inventory.empty")}</p>
      ) : (
        <div className="landlord-card">
          <ul className="landlord-list">
            {visibleItems.map((item) => {
              const photo = item.photoDocumentId
                ? data.documents.find((d) => d.id === item.photoDocumentId)
                : null;
              return (
                <li key={item.id}>
                  <strong>
                    {item.quantity}x {item.name}
                  </strong>
                  {item.condition ? ` (${item.condition})` : ""} ·{" "}
                  {item.scope === "shared" ? t("inventory.scopeShared") : t("inventory.scopeUnit")}
                  {photo ? ` · ${t("inventory.hasPhoto")}: ${photo.name}` : ""}{" "}
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => void onDelete(item.id)}
                  >
                    {t("inventory.delete")}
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
