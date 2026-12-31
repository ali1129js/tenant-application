import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useI18n } from "../i18n/useI18n";
import {
  newId,
  parentIsValid,
  parseArea,
  PropertyFieldsSchema,
  UNIT_TYPES,
  UNIT_USES,
  UnitSchema,
  type Property,
  type PropertyFields,
  type Unit,
  type UnitInput,
  type UnitType,
  type UnitUse,
} from "./schema";
import type { I18n } from "../i18n/strings";
import type { LandlordRepository } from "./db";
import { DocumentsPanel } from "./DocumentsPanel";
import { CostsPanel } from "./CostsPanel";
import { AttachmentsPanel } from "./AttachmentsPanel";
import { InventoryPanel } from "./InventoryPanel";
import { EnergyPanel } from "./ListingPanel";
import type { DocumentRecord, LandlordData } from "./schema";
import { FormField } from "../components/FormField";
import { BUNDESLAENDER } from "./contract";

function typeLabel(t: I18n["t"], type: UnitType): string {
  const labels: Record<UnitType, string> = {
    apartment: t("landlord.type.apartment"),
    room: t("landlord.type.room"),
    attic: t("landlord.type.attic"),
    basement: t("landlord.type.basement"),
    parking: t("landlord.type.parking"),
    other: t("landlord.type.other"),
  };
  return labels[type];
}

function usageLabel(t: I18n["t"], use: UnitUse): string {
  return use === "residential" ? t("landlord.use.residential") : t("landlord.use.non-residential");
}

interface FormControls {
  onCancel: () => void;
}

function useFocusFirst() {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, []);
  return ref;
}

function FormErrors({ validation, failed }: { validation: string | null; failed: boolean }) {
  const { t } = useI18n();
  return (
    <>
      {validation ? (
        <p className="field-error" role="alert">
          {validation}
        </p>
      ) : null}
      {failed ? (
        <p className="landlord-error" role="alert">
          {t("landlord.saveError")}
        </p>
      ) : null}
    </>
  );
}

function FormActions({ saving, onCancel }: FormControls & { saving: boolean }) {
  const { t } = useI18n();
  return (
    <div className="landlord-actions">
      <button type="submit" className="btn btn-primary">
        {saving ? t("landlord.saving") : t("landlord.save")}
      </button>
      <button type="button" className="btn" onClick={onCancel} disabled={saving}>
        {t("landlord.cancel")}
      </button>
    </div>
  );
}

const PROPERTY_KEYS = ["name", "street", "houseNumber", "postalCode", "city"] as const;

export function PropertyForm({
  property,
  onSave,
  onCancel,
}: FormControls & {
  property?: Property;
  onSave: (fields: PropertyFields) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const uid = useId();
  const ref = useFocusFirst();
  const [id] = useState(() => property?.id ?? newId());
  const [values, setValues] = useState({
    name: property?.name ?? "",
    street: property?.street ?? "",
    houseNumber: property?.houseNumber ?? "",
    postalCode: property?.postalCode ?? "",
    city: property?.city ?? "",
    bundesland: property?.bundesland ?? "",
    houseRules: property?.houseRules ?? "",
  });
  const [validation, setValidation] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const labels = {
    name: t("landlord.propertyName"),
    street: t("landlord.street"),
    houseNumber: t("landlord.houseNumber"),
    postalCode: t("landlord.postalCode"),
    city: t("landlord.city"),
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    const parsed = PropertyFieldsSchema.safeParse({ id, ...values });
    if (!parsed.success) {
      setValidation(t("landlord.required"));
      return;
    }
    setValidation(null);
    lock.current = true;
    setSaving(true);
    const ok = await onSave(parsed.data);
    lock.current = false;
    if (!ok) {
      setSaving(false);
      setFailed(true);
    }
  }

  return (
    <form
      className="panel landlord-form"
      ref={ref}
      onSubmit={submit}
      noValidate
      aria-labelledby={uid + "-title"}
    >
      <h2 id={uid + "-title"}>
        {property ? t("landlord.editProperty") : t("landlord.addProperty")}
      </h2>
      <fieldset disabled={saving}>
        <div className="field-grid">
          {PROPERTY_KEYS.map((key) => (
            <FormField label={labels[key]} htmlFor={uid + key} key={key}>
              <input
                id={uid + key}
                value={values[key]}
                required
                maxLength={200}
                onChange={(event) => setValues({ ...values, [key]: event.target.value })}
              />
            </FormField>
          ))}
          <FormField label={t("contract.bundesland")} htmlFor={uid + "bundesland"}>
            <select
              id={uid + "bundesland"}
              value={values.bundesland}
              onChange={(event) => setValues({ ...values, bundesland: event.target.value })}
            >
              <option value="">{t("contract.bundeslandNone")}</option>
              {BUNDESLAENDER.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
          </FormField>
        </div>
        <FormField
          className="field-wide"
          label={t("contract.houseRules")}
          htmlFor={uid + "houseRules"}
        >
          <textarea
            id={uid + "houseRules"}
            rows={3}
            maxLength={10000}
            value={values.houseRules}
            onChange={(event) => setValues({ ...values, houseRules: event.target.value })}
          />
        </FormField>
      </fieldset>
      <FormErrors validation={validation} failed={failed} />
      <FormActions saving={saving} onCancel={onCancel} />
    </form>
  );
}

export function UnitForm({
  property,
  unit,
  parentId = null,
  onSave,
  onCancel,
}: FormControls & {
  property: Property;
  unit?: Unit;
  parentId?: string | null;
  onSave: (unit: UnitInput) => Promise<boolean>;
}) {
  const { t, lang } = useI18n();
  const uid = useId();
  const ref = useFocusFirst();
  const [id] = useState(() => unit?.id ?? newId());
  const [name, setName] = useState(unit?.name ?? "");
  const [type, setType] = useState<UnitType>(unit?.type ?? (parentId ? "room" : "apartment"));
  const [use, setUse] = useState<UnitUse>(unit?.use ?? "residential");
  const [floor, setFloor] = useState(
    unit?.floor ?? property.units.find((other) => other.id === parentId)?.floor ?? "",
  );
  const [area, setArea] = useState(
    unit ? (lang === "de" ? String(unit.area).replace(".", ",") : String(unit.area)) : "",
  );
  const [ownerOccupied, setOwnerOccupied] = useState(unit?.ownerOccupied ?? false);
  const [parent, setParent] = useState(unit?.parentId ?? parentId ?? "");
  const [validation, setValidation] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const apartments = property.units.filter(
    (other) => other.type === "apartment" && other.parentId === null && other.id !== id,
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    const parsedArea = parseArea(area);
    if (!name.trim()) {
      setValidation(t("landlord.required"));
      return;
    }
    if (parsedArea === null) {
      setValidation(t("landlord.invalidArea"));
      return;
    }
    const parsed = UnitSchema.safeParse({
      id,
      name,
      type,
      use,
      floor,
      area: parsedArea,
      ownerOccupied,
      parentId: type === "room" && parent ? parent : null,
    });
    if (!parsed.success) {
      setValidation(t("landlord.required"));
      return;
    }
    if (!parentIsValid(property.units, parsed.data)) {
      setValidation(t("landlord.invalidParent"));
      return;
    }
    setValidation(null);
    lock.current = true;
    setSaving(true);
    // Pass only the edited details, so the saved unit file is not reset to its defaults.
    const ok = await onSave({
      id,
      name,
      type,
      use,
      floor,
      area: parsedArea,
      ownerOccupied,
      parentId: type === "room" && parent ? parent : null,
    });
    lock.current = false;
    if (!ok) {
      setSaving(false);
      setFailed(true);
    }
  }

  return (
    <form
      className="landlord-card landlord-form landlord-subform"
      ref={ref}
      onSubmit={submit}
      noValidate
      aria-labelledby={uid + "-title"}
    >
      <h3 id={uid + "-title"}>
        {unit ? t("landlord.editUnit") : parentId ? t("landlord.addRoom") : t("landlord.addUnit")}
      </h3>
      <fieldset disabled={saving}>
        <div className="field-grid">
          <FormField label={t("landlord.unitName")} htmlFor={uid + "name"}>
            <input
              id={uid + "name"}
              value={name}
              required
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          <FormField label={t("landlord.type")} htmlFor={uid + "type"}>
            <select
              id={uid + "type"}
              value={type}
              onChange={(e) => setType(e.target.value as UnitType)}
            >
              {UNIT_TYPES.map((value) => (
                <option key={value} value={value}>
                  {typeLabel(t, value)}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={t("landlord.use")} htmlFor={uid + "use"}>
            <select
              id={uid + "use"}
              value={use}
              onChange={(e) => setUse(e.target.value as UnitUse)}
            >
              {UNIT_USES.map((value) => (
                <option key={value} value={value}>
                  {usageLabel(t, value)}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={t("landlord.floor")} htmlFor={uid + "floor"}>
            <input
              id={uid + "floor"}
              value={floor}
              maxLength={200}
              onChange={(e) => setFloor(e.target.value)}
            />
          </FormField>
          <FormField label={t("landlord.area")} htmlFor={uid + "area"}>
            <input
              id={uid + "area"}
              inputMode="decimal"
              value={area}
              required
              onChange={(e) => setArea(e.target.value)}
            />
          </FormField>
          {type === "room" ? (
            <FormField label={t("landlord.parent")} htmlFor={uid + "parent"}>
              <select
                id={uid + "parent"}
                value={parent}
                onChange={(e) => setParent(e.target.value)}
              >
                <option value="">{t("landlord.noParent")}</option>
                {apartments.map((apartment) => (
                  <option key={apartment.id} value={apartment.id}>
                    {apartment.name}
                  </option>
                ))}
              </select>
            </FormField>
          ) : null}
        </div>
        <label className="landlord-check">
          <input
            type="checkbox"
            checked={ownerOccupied}
            onChange={(e) => setOwnerOccupied(e.target.checked)}
          />
          {t("landlord.ownerOccupied")}
        </label>
      </fieldset>
      <FormErrors validation={validation} failed={failed} />
      <FormActions saving={saving} onCancel={onCancel} />
    </form>
  );
}

export function PropertyView({
  property,
  disabled,
  onEdit,
  onAddUnit,
  onEditUnit,
  onOpenUnit,
  documents,
  repository,
  onDataChange,
  landlordData,
  children,
}: {
  property: Property;
  disabled: boolean;
  onEdit: () => void;
  onAddUnit: (parentId: string | null) => void;
  onEditUnit: (unit: Unit) => void;
  onOpenUnit: (unitId: string) => void;
  documents?: DocumentRecord[];
  repository?: LandlordRepository;
  onDataChange?: (data: LandlordData) => void;
  landlordData?: LandlordData;
  children?: ReactNode;
}) {
  const { t, lang } = useI18n();
  const uid = useId();
  const number = new Intl.NumberFormat(lang === "de" ? "de-DE" : "en-GB", {
    maximumFractionDigits: 2,
  });
  // Archived rooms of an archived apartment are restored together with it, so only the apartment
  // is listed. A room archived on its own is listed by itself.
  const archived = property.units.filter((unit) => {
    if (!unit.archived) return false;
    const parent = unit.parentId ? property.units.find((o) => o.id === unit.parentId) : undefined;
    return !parent?.archived;
  });

  function details(unit: Unit) {
    return [
      typeLabel(t, unit.type),
      usageLabel(t, unit.use),
      unit.floor,
      `${number.format(unit.area)} m²`,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  function renderUnit(unit: Unit) {
    const rooms = property.units.filter((other) => other.parentId === unit.id && !other.archived);
    return (
      <li key={unit.id} className="landlord-unit">
        <div className="landlord-unit-row">
          <div>
            <strong>{unit.name}</strong>
            <span className="landlord-badge">
              {unit.ownerOccupied ? t("landlord.ownerOccupied") : t("landlord.forRent")}
            </span>
            <p className="landlord-details">{details(unit)}</p>
          </div>
          <div className="landlord-actions">
            <a
              className="btn btn-small"
              href={window.location.pathname + "?view=landlord&unit=" + encodeURIComponent(unit.id)}
              aria-label={t("unit.openNamed", { name: unit.name })}
              onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
                event.preventDefault();
                onOpenUnit(unit.id);
              }}
            >
              {t("unit.open")}
            </a>
            <button
              type="button"
              className="btn btn-small"
              aria-label={t("landlord.editNamed", { name: unit.name })}
              disabled={disabled}
              onClick={() => onEditUnit(unit)}
            >
              {t("landlord.edit")}
            </button>
            {unit.type === "apartment" ? (
              <button
                type="button"
                className="btn btn-small"
                aria-label={t("landlord.addRoomTo", { name: unit.name })}
                disabled={disabled}
                onClick={() => onAddUnit(unit.id)}
              >
                {t("landlord.addRoom")}
              </button>
            ) : null}
          </div>
        </div>
        {rooms.length > 0 ? (
          <ul className="landlord-rooms" aria-label={t("landlord.roomsOf", { name: unit.name })}>
            {rooms.map((room) => renderUnit(room))}
          </ul>
        ) : null}
      </li>
    );
  }

  return (
    <section className="panel card-3d landlord-property" aria-labelledby={uid}>
      <div className="landlord-unit-row">
        <div>
          <h2 id={uid}>{property.name}</h2>
          <p>
            {property.street} {property.houseNumber}, {property.postalCode} {property.city}
          </p>
        </div>
        <div className="landlord-actions">
          <button
            type="button"
            className="btn"
            aria-label={t("landlord.editNamed", { name: property.name })}
            disabled={disabled}
            onClick={onEdit}
          >
            {t("landlord.editProperty")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={disabled}
            onClick={() => onAddUnit(null)}
          >
            {t("landlord.addUnit")}
          </button>
        </div>
      </div>
      {property.units.length === 0 ? (
        <p>{t("landlord.noUnits")}</p>
      ) : (
        <ul className="landlord-units" aria-label={t("landlord.unitsOf", { name: property.name })}>
          {property.units
            .filter((unit) => unit.parentId === null && !unit.archived)
            .map(renderUnit)}
        </ul>
      )}
      {archived.length > 0 ? (
        <details className="landlord-archived">
          <summary>{t("unit.archivedList", { count: archived.length })}</summary>
          <ul className="landlord-units">
            {archived.map((unit) => (
              <li key={unit.id} className="landlord-unit">
                <div className="landlord-unit-row">
                  <strong>{unit.name}</strong>
                  <a
                    className="btn btn-small"
                    href={
                      window.location.pathname +
                      "?view=landlord&unit=" +
                      encodeURIComponent(unit.id)
                    }
                    aria-label={t("unit.openNamed", { name: unit.name })}
                    onClick={(event) => {
                      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey)
                        return;
                      event.preventDefault();
                      onOpenUnit(unit.id);
                    }}
                  >
                    {t("unit.open")}
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {children}
      {repository && onDataChange ? (
        <EnergyPanel property={property} repository={repository} onDataChange={onDataChange} />
      ) : null}
      {landlordData && repository && onDataChange ? (
        <CostsPanel
          property={property}
          data={landlordData}
          repository={repository}
          onDataChange={onDataChange}
        />
      ) : null}

      {landlordData && repository && onDataChange ? (
        <AttachmentsPanel
          property={property}
          data={landlordData}
          repository={repository}
          onDataChange={onDataChange}
        />
      ) : null}

      {landlordData && repository && onDataChange ? (
        <InventoryPanel
          property={property}
          data={landlordData}
          repository={repository}
          onDataChange={onDataChange}
        />
      ) : null}
      {documents && repository && onDataChange ? (
        <DocumentsPanel
          ownerType="property"
          ownerId={property.id}
          ownerName={property.name}
          documents={documents}
          repository={repository}
          onDataChange={onDataChange}
        />
      ) : null}
    </section>
  );
}
