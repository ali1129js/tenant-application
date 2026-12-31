import { formatDay } from "../lib/dates";
import type { LandlordRepository } from "./db";
import { DocumentsPanel } from "./DocumentsPanel";
import { ListingPanel } from "./ListingPanel";
import { EnquiriesPanel } from "./EnquiriesPanel";
import { ApplicationsPanel } from "./ApplicationsPanel";
import { TenancyPanel } from "./TenancyPanel";
import { InventoryPanel } from "./InventoryPanel";
import { HandoverPanel } from "./HandoverPanel";
import type { DocumentRecord, LandlordData } from "./schema";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useI18n } from "../i18n/useI18n";
import type { I18n } from "../i18n/strings";
import type { UnitType } from "./schema";
import { DEPOSIT_LIMIT, depositTooHigh, landlordHref, unitHref, warmmieteCents } from "./unitFile";
import {
  ADVERTISING_MODES,
  formatMoneyInput,
  NEBENKOSTEN_KINDS,
  parseMoney,
  type AdvertisingMode,
  type NebenkostenKind,
  type Property,
  type Unit,
  type UnitFileFields,
} from "./schema";
import { FormField } from "../components/FormField";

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

type MoneyKey = "kaltmieteCents" | "nebenkostenCents" | "depositCents";

export function UnitView({
  property,
  unit,
  onSave,
  onDuplicate,
  onSetArchived,
  onOpenUnit,
  onBack,
  documents,
  repository,
  onDataChange,
  landlordData,
}: {
  property: Property;
  unit: Unit;
  onSave: (fields: UnitFileFields) => Promise<boolean>;
  onDuplicate: () => Promise<boolean>;
  onSetArchived: (archived: boolean) => Promise<boolean>;
  onOpenUnit: (unitId: string) => void;
  onBack: () => void;
  documents?: DocumentRecord[];
  repository?: LandlordRepository;
  onDataChange?: (data: LandlordData) => void;
  landlordData?: LandlordData;
}) {
  const { t, lang } = useI18n();
  const uid = useId();
  const locale = lang === "de" ? "de-DE" : "en-GB";
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" });
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const heading = useRef<HTMLHeadingElement>(null);

  const [code, setCode] = useState(unit.code);
  const [amounts, setAmounts] = useState<Record<MoneyKey, string>>({
    kaltmieteCents: formatMoneyInput(unit.kaltmieteCents, lang),
    nebenkostenCents: formatMoneyInput(unit.nebenkostenCents, lang),
    depositCents: formatMoneyInput(unit.depositCents, lang),
  });
  const [kind, setKind] = useState<NebenkostenKind>(unit.nebenkostenKind);
  const [availableFrom, setAvailableFrom] = useState(unit.availableFrom);
  const [furnishing, setFurnishing] = useState(unit.furnishing);
  const [shared, setShared] = useState(unit.sharedFacilities);
  const [notes, setNotes] = useState(unit.privateNotes);
  const [mode, setMode] = useState<AdvertisingMode>(unit.advertisingMode);
  const [errors, setErrors] = useState<Partial<Record<MoneyKey, string>>>({});
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"archive" | "restore" | null>(null);
  const lock = useRef(false);

  useEffect(() => {
    heading.current?.focus();
  }, [unit.id]);

  const parent = unit.parentId ? property.units.find((other) => other.id === unit.parentId) : null;
  const rooms = property.units.filter((other) => other.parentId === unit.id);
  const warm = warmmieteCents(unit);
  const show = (value: number | null) =>
    value === null ? t("unit.notSet") : money.format(value / 100);

  const kindLabel: Record<NebenkostenKind, string> = {
    advance: t("unit.nk.advance"),
    flat: t("unit.nk.flat"),
    included: t("unit.nk.included"),
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    const parsed: Partial<Record<MoneyKey, number | null>> = {};
    const nextErrors: Partial<Record<MoneyKey, string>> = {};
    for (const key of ["kaltmieteCents", "nebenkostenCents", "depositCents"] as const) {
      if (key === "nebenkostenCents" && kind === "included") {
        parsed[key] = unit.nebenkostenCents;
        continue;
      }
      const result = parseMoney(amounts[key]);
      if (result.ok) parsed[key] = result.cents;
      else nextErrors[key] = t("unit.invalidAmount");
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setFailed(false);
    lock.current = true;
    setSaving(true);
    const ok = await onSave({
      code: code.trim(),
      kaltmieteCents: parsed.kaltmieteCents ?? null,
      nebenkostenKind: kind,
      nebenkostenCents: parsed.nebenkostenCents ?? null,
      depositCents: parsed.depositCents ?? null,
      availableFrom,
      furnishing: furnishing.trim(),
      sharedFacilities: shared.trim(),
      privateNotes: notes.trim(),
      advertisingMode: unit.type === "apartment" ? mode : unit.advertisingMode,
    });
    lock.current = false;
    setSaving(false);
    if (!ok) setFailed(true);
  }

  async function runAction(action: () => Promise<boolean>) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const ok = await action();
    setBusy(false);
    setConfirm(null);
    if (!ok) setFailed(true);
  }

  function moneyField(key: MoneyKey, label: string) {
    return (
      <FormField className="field-short" label={label} htmlFor={uid + key}>
        <input
          id={uid + key}
          inputMode="decimal"
          value={amounts[key]}
          aria-invalid={errors[key] ? true : undefined}
          aria-describedby={errors[key] ? uid + key + "-error" : undefined}
          onChange={(e) => setAmounts({ ...amounts, [key]: e.target.value })}
        />
        {errors[key] ? (
          <p className="field-error" id={uid + key + "-error"} role="alert">
            {errors[key]}
          </p>
        ) : null}
      </FormField>
    );
  }

  return (
    <div className="stack landlord unit-file">
      <p>
        <a
          href={landlordHref()}
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            onBack();
          }}
        >
          {t("unit.back")}
        </a>
      </p>
      <section className="panel card-3d" aria-labelledby={uid + "title"}>
        <h1 id={uid + "title"} ref={heading} tabIndex={-1}>
          {unit.name}
        </h1>
        <p className="landlord-details">
          {property.name} · {property.street} {property.houseNumber}, {property.postalCode}{" "}
          {property.city}
          {parent ? " · " + t("unit.inApartment", { name: parent.name }) : ""}
        </p>
        {unit.archived ? (
          <p className="landlord-badge" role="note">
            {t("unit.archivedBadge")}
          </p>
        ) : null}
        <dl className="unit-summary">
          <div>
            <dt>{t("landlord.type")}</dt>
            <dd>{typeLabel(t, unit.type)}</dd>
          </div>
          <div>
            <dt>{t("landlord.use")}</dt>
            <dd>
              {unit.use === "residential"
                ? t("landlord.use.residential")
                : t("landlord.use.non-residential")}
            </dd>
          </div>
          <div>
            <dt>{t("landlord.floor")}</dt>
            <dd>{unit.floor || t("unit.notSet")}</dd>
          </div>
          <div>
            <dt>{t("landlord.area")}</dt>
            <dd>{number.format(unit.area)} m²</dd>
          </div>
          <div>
            <dt>{t("unit.code")}</dt>
            <dd>{unit.code || t("unit.notSet")}</dd>
          </div>
          <div>
            <dt>{t("unit.kaltmiete")}</dt>
            <dd>{show(unit.kaltmieteCents)}</dd>
          </div>
          <div>
            <dt>{t("unit.nebenkosten")}</dt>
            <dd>
              {kindLabel[unit.nebenkostenKind]}
              {unit.nebenkostenKind !== "included" && unit.nebenkostenCents !== null
                ? " · " + money.format(unit.nebenkostenCents / 100)
                : ""}
            </dd>
          </div>
          <div>
            <dt>{t("unit.warmmiete")}</dt>
            <dd data-testid="warmmiete">{show(warm)}</dd>
          </div>
          <div>
            <dt>{t("unit.deposit")}</dt>
            <dd>{show(unit.depositCents)}</dd>
          </div>
          <div>
            <dt>{t("unit.availableFrom")}</dt>
            <dd>{unit.availableFrom ? formatDay(unit.availableFrom, lang) : t("unit.notSet")}</dd>
          </div>
          <div>
            <dt>{t("unit.furnishing")}</dt>
            <dd>{unit.furnishing || t("unit.notSet")}</dd>
          </div>
          <div>
            <dt>{t("unit.shared")}</dt>
            <dd>{unit.sharedFacilities || t("unit.notSet")}</dd>
          </div>
          <div>
            <dt>{t("unit.notes")}</dt>
            <dd>{unit.privateNotes || t("unit.notSet")}</dd>
          </div>
          {unit.type === "apartment" ? (
            <div>
              <dt>{t("unit.advertising")}</dt>
              <dd>
                {unit.advertisingMode === "rooms" ? t("unit.mode.rooms") : t("unit.mode.whole")}
              </dd>
            </div>
          ) : null}
        </dl>
        {depositTooHigh(unit) ? (
          <p className="unit-warning" role="note">
            {t("unit.depositWarning", { n: DEPOSIT_LIMIT })}
          </p>
        ) : null}

        {rooms.length > 0 ? (
          <div>
            <h2>{t("unit.rooms")}</h2>
            <ul className="landlord-rooms">
              {rooms.map((room) => (
                <li key={room.id}>
                  <a
                    href={unitHref(room.id)}
                    onClick={(event) => {
                      if (event.button !== 0 || event.metaKey || event.ctrlKey) return;
                      event.preventDefault();
                      onOpenUnit(room.id);
                    }}
                  >
                    {room.name}
                  </a>
                  {room.kaltmieteCents !== null
                    ? " · " + money.format(room.kaltmieteCents / 100)
                    : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <form
        className="panel landlord-form"
        onSubmit={submit}
        noValidate
        aria-labelledby={uid + "edit"}
      >
        <h2 id={uid + "edit"}>{t("unit.editFile")}</h2>
        <fieldset disabled={saving}>
          <div className="field-grid">
            <FormField label={t("unit.code")} htmlFor={uid + "code"}>
              <input
                id={uid + "code"}
                value={code}
                maxLength={50}
                onChange={(e) => setCode(e.target.value)}
              />
            </FormField>
            {moneyField("kaltmieteCents", t("unit.kaltmieteInput"))}
            <FormField label={t("unit.nebenkostenKind")} htmlFor={uid + "kind"}>
              <select
                id={uid + "kind"}
                value={kind}
                onChange={(e) => setKind(e.target.value as NebenkostenKind)}
              >
                {NEBENKOSTEN_KINDS.map((value) => (
                  <option key={value} value={value}>
                    {kindLabel[value]}
                  </option>
                ))}
              </select>
            </FormField>
            {kind !== "included"
              ? moneyField("nebenkostenCents", t("unit.nebenkostenInput"))
              : null}
            {moneyField("depositCents", t("unit.depositInput"))}
            <FormField label={t("unit.availableFrom")} htmlFor={uid + "from"}>
              <input
                id={uid + "from"}
                type="date"
                value={availableFrom}
                onChange={(e) => setAvailableFrom(e.target.value)}
              />
            </FormField>
            <FormField label={t("unit.furnishing")} htmlFor={uid + "furnishing"}>
              <input
                id={uid + "furnishing"}
                value={furnishing}
                maxLength={200}
                onChange={(e) => setFurnishing(e.target.value)}
              />
            </FormField>
            {unit.type === "apartment" ? (
              <FormField label={t("unit.advertising")} htmlFor={uid + "mode"}>
                <select
                  id={uid + "mode"}
                  value={mode}
                  onChange={(e) => setMode(e.target.value as AdvertisingMode)}
                >
                  {ADVERTISING_MODES.map((value) => (
                    <option key={value} value={value}>
                      {value === "rooms" ? t("unit.mode.rooms") : t("unit.mode.whole")}
                    </option>
                  ))}
                </select>
              </FormField>
            ) : null}
          </div>
          <FormField label={t("unit.shared")} htmlFor={uid + "shared"}>
            <textarea
              id={uid + "shared"}
              rows={4}
              maxLength={2000}
              value={shared}
              onChange={(e) => setShared(e.target.value)}
            />
          </FormField>
          <FormField label={t("unit.notes")} htmlFor={uid + "notes"}>
            <textarea
              id={uid + "notes"}
              rows={4}
              maxLength={5000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </FormField>
        </fieldset>
        {failed ? (
          <p className="landlord-error" role="alert">
            {t("landlord.saveError")}
          </p>
        ) : null}
        <div className="landlord-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? t("landlord.saving") : t("unit.save")}
          </button>
        </div>
      </form>

      {landlordData && repository && onDataChange ? (
        <ApplicationsPanel
          property={property}
          unit={unit}
          data={landlordData}
          repository={repository}
          onDataChange={onDataChange}
        />
      ) : null}

      {landlordData && repository && onDataChange ? (
        <TenancyPanel
          unit={unit}
          data={landlordData}
          repository={repository}
          onDataChange={onDataChange}
        />
      ) : null}

      {landlordData && repository && onDataChange ? (
        <HandoverPanel
          property={property}
          unit={unit}
          data={landlordData}
          repository={repository}
          onDataChange={onDataChange}
        />
      ) : null}

      {landlordData && repository && onDataChange ? (
        <InventoryPanel
          property={property}
          unit={unit}
          data={landlordData}
          repository={repository}
          onDataChange={onDataChange}
        />
      ) : null}

      {landlordData && repository && onDataChange ? (
        <EnquiriesPanel
          property={property}
          unit={unit}
          data={landlordData}
          repository={repository}
          onDataChange={onDataChange}
        />
      ) : null}

      {documents && repository && onDataChange ? (
        <ListingPanel
          property={property}
          unit={unit}
          documents={documents}
          repository={repository}
          onDataChange={onDataChange}
        />
      ) : null}

      {documents && repository && onDataChange ? (
        <DocumentsPanel
          ownerType="unit"
          ownerId={unit.id}
          ownerName={unit.name}
          documents={documents}
          repository={repository}
          onDataChange={onDataChange}
        />
      ) : null}

      <section className="panel landlord-section" aria-labelledby={uid + "manage"}>
        <h2 id={uid + "manage"}>{t("unit.manage")}</h2>
        <p className="field-hint">{t("unit.duplicateHint")}</p>
        <div className="landlord-actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void runAction(onDuplicate)}
          >
            {t("unit.duplicate")}
          </button>
          {unit.archived ? (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => setConfirm("restore")}
            >
              {t("unit.restore")}
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => setConfirm("archive")}
            >
              {t("unit.archive")}
            </button>
          )}
        </div>
        {confirm ? (
          <div className="unit-confirm" role="group" aria-labelledby={uid + "confirm"}>
            <p id={uid + "confirm"}>
              {confirm === "archive"
                ? rooms.length > 0
                  ? t("unit.confirmArchiveWithRooms", { name: unit.name })
                  : t("unit.confirmArchive", { name: unit.name })
                : rooms.length > 0
                  ? t("unit.confirmRestoreWithRooms", { name: unit.name })
                  : t("unit.confirmRestore", { name: unit.name })}
            </p>
            <div className="landlord-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void runAction(() => onSetArchived(confirm === "archive"))}
              >
                {confirm === "archive" ? t("unit.archive") : t("unit.restore")}
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => setConfirm(null)}
              >
                {t("landlord.cancel")}
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

export function UnknownUnit({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  return (
    <div className="stack landlord">
      <section className="panel" role="alert">
        <h1>{t("unit.unknownTitle")}</h1>
        <p>{t("unit.unknown")}</p>
        <a
          className="btn"
          href={landlordHref()}
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey) return;
            event.preventDefault();
            onBack();
          }}
        >
          {t("unit.back")}
        </a>
      </section>
    </div>
  );
}
