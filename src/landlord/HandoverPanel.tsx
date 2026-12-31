import { useId, useState, type ChangeEvent, type FormEvent } from "react";
import { FormField } from "../components/FormField";
import { useI18n } from "../i18n/useI18n";
import { formatDay } from "../lib/dates";
import { CONTRACT_DISCLAIMER } from "./contract";
import type { LandlordRepository } from "./db";
import { validateDocumentFile } from "./files";
import {
  buildInitialProtocol,
  buildWohnungsgeberConfirmation,
  canIssueWohnungsgeberConfirmation,
} from "./handover";
import {
  newId,
  type HandoverKind,
  type HandoverProtocol,
  type LandlordData,
  type Property,
  type Unit,
} from "./schema";

/** APF-26: Move-in and move-out handover protocols plus § 19 BMG Wohnungsgeberbestätigung. */
export function HandoverPanel({
  property,
  unit,
  data,
  repository,
  onDataChange,
}: {
  property: Property;
  unit: Unit;
  data: LandlordData;
  repository: LandlordRepository;
  onDataChange: (data: LandlordData) => void;
}) {
  const { t, lang } = useI18n();
  const uid = useId();
  const tenancies = data.tenancies.filter((item) => item.unitId === unit.id);
  const [selectedTenancyId, setSelectedTenancyId] = useState<string>(tenancies[0]?.id ?? "");
  const [editing, setEditing] = useState<HandoverProtocol | null>(null);
  const [printMode, setPrintMode] = useState<"none" | "protocol" | "bmg">("none");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const activeTenancy =
    tenancies.find((item) => item.id === selectedTenancyId) ?? tenancies[0] ?? null;

  const moveIn = activeTenancy
    ? (data.handoverProtocols.find(
        (p) => p.tenancyId === activeTenancy.id && p.kind === "move_in",
      ) ?? null)
    : null;
  const moveOut = activeTenancy
    ? (data.handoverProtocols.find(
        (p) => p.tenancyId === activeTenancy.id && p.kind === "move_out",
      ) ?? null)
    : null;

  function openEditor(kind: HandoverKind) {
    if (!activeTenancy) return;
    const existing = kind === "move_in" ? moveIn : moveOut;
    setEditing(
      existing
        ? structuredClone(existing)
        : buildInitialProtocol(data, property, unit, activeTenancy, kind, lang),
    );
    setPrintMode("none");
    setError(null);
    setStatus(null);
  }

  async function onSave(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const next = await repository.saveHandoverProtocol(editing);
      onDataChange(next);
      setStatus(t("handover.saved"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("landlord.saveError"));
    } finally {
      setBusy(false);
    }
  }

  async function onUploadPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !editing) return;
    setBusy(true);
    setError(null);
    try {
      const validated = await validateDocumentFile(file);
      if (!validated.ok || validated.mimeType === "application/pdf") {
        setError(t("inventory.photoInvalid"));
        return;
      }
      // Ensure protocol is saved before attaching a photo
      await repository.saveHandoverProtocol(editing);
      const blob = new Blob([validated.bytes.buffer as ArrayBuffer], { type: validated.mimeType });
      const docId = newId();
      const next = await repository.addHandoverPhoto(
        editing.id,
        {
          id: docId,
          ownerType: "unit",
          ownerId: unit.id,
          name: file.name,
          mimeType: validated.mimeType,
          sizeBytes: validated.bytes.byteLength,
          category: "photo",
          documentDate: editing.date,
          expiryDate: "",
          isListingPhoto: false,
          photoOrder: 0,
          isCover: false,
          createdAt: new Date().toISOString(),
        },
        blob,
      );
      onDataChange(next);
      const refreshed = next.handoverProtocols.find((p) => p.id === editing.id);
      if (refreshed) setEditing(structuredClone(refreshed));
      setStatus(t("handover.photoAdded"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("landlord.saveError"));
    } finally {
      setBusy(false);
    }
  }

  async function onRemovePhoto(docId: string) {
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      const next = await repository.removeHandoverPhoto(editing.id, docId);
      onDataChange(next);
      const refreshed = next.handoverProtocols.find((p) => p.id === editing.id);
      if (refreshed) setEditing(structuredClone(refreshed));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("landlord.saveError"));
    } finally {
      setBusy(false);
    }
  }

  const bmg =
    activeTenancy && moveIn && canIssueWohnungsgeberConfirmation(unit)
      ? buildWohnungsgeberConfirmation(data, property, unit, activeTenancy, moveIn)
      : null;

  const isMoveOut = editing?.kind === "move_out";

  return (
    <section className="panel landlord-section" aria-labelledby={uid + "-title"}>
      <h3 id={uid + "-title"}>{t("handover.title")}</h3>
      <p className="field-hint">{t("handover.hint")}</p>

      {tenancies.length === 0 ? (
        <p className="landlord-empty">{t("handover.noTenancies")}</p>
      ) : (
        <>
          <div className="landlord-card">
            <div className="field-grid">
              <FormField label={t("handover.selectTenancy")} htmlFor={uid + "-tenancy"}>
                <select
                  id={uid + "-tenancy"}
                  value={activeTenancy?.id ?? ""}
                  onChange={(e) => {
                    setSelectedTenancyId(e.target.value);
                    setEditing(null);
                    setPrintMode("none");
                  }}
                >
                  {tenancies.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.tenantName} ({formatDay(item.startDate, lang)})
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
            <div className="landlord-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openEditor("move_in")}
              >
                {moveIn ? t("handover.editMoveIn") : t("handover.createMoveIn")}
              </button>
              <button type="button" className="btn" onClick={() => openEditor("move_out")}>
                {moveOut ? t("handover.editMoveOut") : t("handover.createMoveOut")}
              </button>
              {bmg ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPrintMode(printMode === "bmg" ? "none" : "bmg")}
                >
                  {t("handover.bmgButton")}
                </button>
              ) : null}
            </div>
          </div>

          {editing ? (
            <form className="landlord-card landlord-form no-print" onSubmit={onSave} noValidate>
              <h4>
                {editing.kind === "move_in"
                  ? t("handover.moveInHeading")
                  : t("handover.moveOutHeading")}
              </h4>
              <div className="field-grid">
                <FormField label={t("handover.date")} htmlFor={uid + "-date"}>
                  <input
                    id={uid + "-date"}
                    type="date"
                    value={editing.date}
                    onChange={(e) => setEditing({ ...editing, date: e.target.value })}
                  />
                </FormField>
                <FormField
                  className="field-short"
                  label={t("handover.time")}
                  htmlFor={uid + "-time"}
                >
                  <input
                    id={uid + "-time"}
                    value={editing.time}
                    maxLength={40}
                    onChange={(e) => setEditing({ ...editing, time: e.target.value })}
                  />
                </FormField>
                <FormField label={t("handover.participants")} htmlFor={uid + "-part"}>
                  <input
                    id={uid + "-part"}
                    value={editing.participants}
                    maxLength={500}
                    onChange={(e) => setEditing({ ...editing, participants: e.target.value })}
                  />
                </FormField>
              </div>

              <h5>{t("handover.roomsTitle")}</h5>
              {editing.rooms.map((room, idx) => {
                const prev = isMoveOut
                  ? moveIn?.rooms.find((r) => r.roomName === room.roomName)
                  : undefined;
                return (
                  <div key={idx} className="landlord-card">
                    <p>
                      <strong>{room.roomName}</strong> (
                      {room.scope === "shared"
                        ? t("inventory.scopeShared")
                        : t("inventory.scopeUnit")}
                      )
                    </p>
                    {prev ? (
                      <p className="field-hint">
                        {t("handover.moveInValue")}: {prev.condition || "-"} /{" "}
                        {prev.cleanliness || "-"} / {prev.defects || "-"}
                      </p>
                    ) : null}
                    <div className="field-grid">
                      <FormField label={t("handover.condition")}>
                        <input
                          value={room.condition}
                          onChange={(e) => {
                            const rooms = [...editing.rooms];
                            rooms[idx] = { ...room, condition: e.target.value };
                            setEditing({ ...editing, rooms });
                          }}
                        />
                      </FormField>
                      <FormField label={t("handover.cleanliness")}>
                        <input
                          value={room.cleanliness}
                          onChange={(e) => {
                            const rooms = [...editing.rooms];
                            rooms[idx] = { ...room, cleanliness: e.target.value };
                            setEditing({ ...editing, rooms });
                          }}
                        />
                      </FormField>
                      <FormField label={t("handover.defects")}>
                        <input
                          value={room.defects}
                          onChange={(e) => {
                            const rooms = [...editing.rooms];
                            rooms[idx] = { ...room, defects: e.target.value };
                            setEditing({ ...editing, rooms });
                          }}
                        />
                      </FormField>
                    </div>
                  </div>
                );
              })}

              <h5>{t("handover.metersTitle")}</h5>
              {editing.meters.map((meter, idx) => {
                const prev = isMoveOut
                  ? moveIn?.meters.find((m) => m.label === meter.label)
                  : undefined;
                return (
                  <div key={idx} className="field-grid">
                    <FormField label={meter.label + " (" + t("handover.meterNumber") + ")"}>
                      <input
                        value={meter.meterNumber}
                        onChange={(e) => {
                          const meters = [...editing.meters];
                          meters[idx] = { ...meter, meterNumber: e.target.value };
                          setEditing({ ...editing, meters });
                        }}
                      />
                    </FormField>
                    <FormField
                      label={
                        meter.label +
                        " (" +
                        t("handover.meterReading") +
                        (prev?.reading ? ` | ${t("handover.moveInValue")}: ${prev.reading}` : "") +
                        ")"
                      }
                    >
                      <input
                        value={meter.reading}
                        onChange={(e) => {
                          const meters = [...editing.meters];
                          meters[idx] = { ...meter, reading: e.target.value };
                          setEditing({ ...editing, meters });
                        }}
                      />
                    </FormField>
                  </div>
                );
              })}

              <h5>{t("handover.keysTitle")}</h5>
              {editing.keys.map((keyItem, idx) => {
                const prev = isMoveOut
                  ? moveIn?.keys.find((k) => k.label === keyItem.label)
                  : undefined;
                return (
                  <div key={idx} className="field-grid">
                    <FormField
                      className="field-short"
                      label={
                        keyItem.label +
                        (prev ? ` (${t("handover.moveInValue")}: ${prev.count})` : "")
                      }
                    >
                      <input
                        type="number"
                        min={0}
                        max={99}
                        value={keyItem.count}
                        onChange={(e) => {
                          const keys = [...editing.keys];
                          keys[idx] = { ...keyItem, count: Number(e.target.value) || 0 };
                          setEditing({ ...editing, keys });
                        }}
                      />
                    </FormField>
                    <FormField label={t("handover.keyNotes")}>
                      <input
                        value={keyItem.notes}
                        onChange={(e) => {
                          const keys = [...editing.keys];
                          keys[idx] = { ...keyItem, notes: e.target.value };
                          setEditing({ ...editing, keys });
                        }}
                      />
                    </FormField>
                  </div>
                );
              })}

              <h5>{t("handover.inventoryTitle")}</h5>
              {editing.inventory.length === 0 ? (
                <p className="field-hint">{t("handover.inventoryEmpty")}</p>
              ) : (
                editing.inventory.map((inv, idx) => {
                  const prev = isMoveOut
                    ? moveIn?.inventory.find((i) => i.name === inv.name && i.scope === inv.scope)
                    : undefined;
                  return (
                    <div key={idx} className="field-grid">
                      <FormField
                        label={
                          `${inv.name} (${inv.scope === "shared" ? t("inventory.scopeShared") : t("inventory.scopeUnit")})` +
                          (prev
                            ? ` | ${t("handover.moveInValue")}: ${prev.quantity}x ${prev.condition}`
                            : "")
                        }
                      >
                        <input
                          value={inv.condition}
                          onChange={(e) => {
                            const inventory = [...editing.inventory];
                            inventory[idx] = { ...inv, condition: e.target.value };
                            setEditing({ ...editing, inventory });
                          }}
                        />
                      </FormField>
                      <FormField className="field-short" label={t("inventory.qtyLabel")}>
                        <input
                          type="number"
                          min={0}
                          max={999}
                          value={inv.quantity}
                          onChange={(e) => {
                            const inventory = [...editing.inventory];
                            inventory[idx] = { ...inv, quantity: Number(e.target.value) || 0 };
                            setEditing({ ...editing, inventory });
                          }}
                        />
                      </FormField>
                    </div>
                  );
                })
              )}

              {editing.kind === "move_in" && canIssueWohnungsgeberConfirmation(unit) ? (
                <div className="field-grid">
                  <FormField label={t("handover.ownerIfDifferent")} htmlFor={uid + "-owner"}>
                    <input
                      id={uid + "-owner"}
                      value={editing.ownerNameIfDifferent}
                      onChange={(e) =>
                        setEditing({ ...editing, ownerNameIfDifferent: e.target.value })
                      }
                    />
                  </FormField>
                  <FormField label={t("handover.additionalResidents")} htmlFor={uid + "-residents"}>
                    <textarea
                      id={uid + "-residents"}
                      rows={2}
                      value={editing.additionalResidents}
                      onChange={(e) =>
                        setEditing({ ...editing, additionalResidents: e.target.value })
                      }
                    />
                  </FormField>
                </div>
              ) : null}

              <FormField
                className="field-wide"
                label={t("handover.notes")}
                htmlFor={uid + "-notes"}
              >
                <textarea
                  id={uid + "-notes"}
                  rows={2}
                  value={editing.notes}
                  onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                />
              </FormField>

              <FormField label={t("handover.photoUpload")} htmlFor={uid + "-photo"}>
                <input
                  id={uid + "-photo"}
                  type="file"
                  accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                  disabled={busy}
                  onChange={(e) => void onUploadPhoto(e)}
                />
              </FormField>
              {editing.photoDocumentIds.length > 0 ? (
                <ul className="landlord-list">
                  {editing.photoDocumentIds.map((docId) => {
                    const doc = data.documents.find((d) => d.id === docId);
                    return (
                      <li key={docId}>
                        {doc?.name ?? docId}{" "}
                        <button
                          type="button"
                          className="btn"
                          onClick={() => void onRemovePhoto(docId)}
                        >
                          {t("inventory.delete")}
                        </button>
                      </li>
                    );
                  })}
                </ul>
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
                  {t("handover.save")}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPrintMode(printMode === "protocol" ? "none" : "protocol")}
                >
                  {t("handover.previewPrint")}
                </button>
              </div>
            </form>
          ) : null}

          {editing && printMode === "protocol" ? (
            <div className="landlord-card">
              <div className="landlord-actions no-print">
                <button type="button" className="btn btn-primary" onClick={() => window.print()}>
                  {t("handover.printNow")}
                </button>
                <button type="button" className="btn" onClick={() => setPrintMode("none")}>
                  {t("contract.close")}
                </button>
              </div>
              <article className="print-document print-document-active contract-sheet">
                <p className="contract-disclaimer" role="note">
                  <strong>{CONTRACT_DISCLAIMER[lang]}</strong>
                </p>
                <h3>
                  {editing.kind === "move_in"
                    ? t("handover.moveInHeading")
                    : t("handover.moveOutHeading")}{" "}
                  ({unit.name})
                </h3>
                <p>
                  {t("handover.date")}: {formatDay(editing.date, lang)}{" "}
                  {editing.time ? `(${editing.time})` : ""} | {t("handover.participants")}:{" "}
                  {editing.participants}
                </p>

                <section className="contract-clause">
                  <h4>{t("handover.roomsTitle")}</h4>
                  {editing.rooms.map((room, i) => {
                    const prev = isMoveOut
                      ? moveIn?.rooms.find((r) => r.roomName === room.roomName)
                      : undefined;
                    return (
                      <p key={i}>
                        <strong>{room.roomName}</strong> (
                        {room.scope === "shared"
                          ? t("inventory.scopeShared")
                          : t("inventory.scopeUnit")}
                        ): {room.condition || "-"} | {t("handover.cleanliness")}:{" "}
                        {room.cleanliness || "-"} | {t("handover.defects")}: {room.defects || "-"}
                        {prev
                          ? ` [${t("handover.moveInValue")}: ${prev.condition || "-"} / ${prev.defects || "-"}]`
                          : ""}
                      </p>
                    );
                  })}
                </section>

                <section className="contract-clause">
                  <h4>{t("handover.metersTitle")}</h4>
                  {editing.meters.map((m, i) => {
                    const prev = isMoveOut
                      ? moveIn?.meters.find((x) => x.label === m.label)
                      : undefined;
                    return (
                      <p key={i}>
                        {m.label} ({m.meterNumber || "-"}): {m.reading || "-"} {m.unit}
                        {prev ? ` (${t("handover.moveInValue")}: ${prev.reading || "-"})` : ""}
                      </p>
                    );
                  })}
                </section>

                <section className="contract-clause">
                  <h4>{t("handover.keysTitle")}</h4>
                  {editing.keys.map((k, i) => {
                    const prev = isMoveOut
                      ? moveIn?.keys.find((x) => x.label === k.label)
                      : undefined;
                    return (
                      <p key={i}>
                        {k.label}: {k.count}
                        {prev ? ` (${t("handover.moveInValue")}: ${prev.count})` : ""}
                        {k.notes ? ` - ${k.notes}` : ""}
                      </p>
                    );
                  })}
                </section>

                {editing.inventory.length > 0 ? (
                  <section className="contract-clause">
                    <h4>{t("handover.inventoryTitle")}</h4>
                    {editing.inventory.map((inv, i) => {
                      const prev = isMoveOut
                        ? moveIn?.inventory.find(
                            (x) => x.name === inv.name && x.scope === inv.scope,
                          )
                        : undefined;
                      return (
                        <p key={i}>
                          {inv.quantity}x {inv.name} (
                          {inv.scope === "shared"
                            ? t("inventory.scopeShared")
                            : t("inventory.scopeUnit")}
                          ): {inv.condition || "-"}
                          {prev
                            ? ` (${t("handover.moveInValue")}: ${prev.quantity}x ${prev.condition || "-"})`
                            : ""}
                        </p>
                      );
                    })}
                  </section>
                ) : null}

                <div className="contract-signatures">
                  <div className="contract-sig-box">
                    <p className="contract-sig-line" />
                    <p>{t("handover.sigLandlord")}</p>
                  </div>
                  <div className="contract-sig-box">
                    <p className="contract-sig-line" />
                    <p>{t("handover.sigTenant")}</p>
                  </div>
                </div>
                <p className="contract-disclaimer">{CONTRACT_DISCLAIMER[lang]}</p>
              </article>
            </div>
          ) : null}

          {bmg && printMode === "bmg" ? (
            <div className="landlord-card">
              <div className="landlord-actions no-print">
                <button type="button" className="btn btn-primary" onClick={() => window.print()}>
                  {t("handover.bmgPrint")}
                </button>
                <button type="button" className="btn" onClick={() => setPrintMode("none")}>
                  {t("contract.close")}
                </button>
              </div>
              <article className="print-document print-document-active contract-sheet">
                <p className="contract-disclaimer" role="note">
                  <strong>{CONTRACT_DISCLAIMER[lang]}</strong>
                </p>
                <h3>{t("handover.bmgTitle")}</h3>
                <p>
                  <strong>{t("handover.bmgLandlord")}:</strong> {bmg.landlordName},{" "}
                  {bmg.landlordAddress}
                </p>
                {bmg.ownerNameIfDifferent ? (
                  <p>
                    <strong>{t("handover.bmgOwner")}:</strong> {bmg.ownerNameIfDifferent}
                  </p>
                ) : null}
                <p>
                  <strong>{t("handover.bmgEvent")}:</strong> {bmg.eventType} am{" "}
                  {formatDay(bmg.moveInDate, "de")}
                </p>
                <p>
                  <strong>{t("handover.bmgDwelling")}:</strong> {bmg.dwellingAddress}
                </p>
                <p>
                  <strong>{t("handover.bmgResidents")}:</strong> {bmg.residents.join(", ")}
                </p>
                <div className="contract-signatures">
                  <div className="contract-sig-box">
                    <p className="contract-sig-line" />
                    <p>{t("handover.sigLandlord")}</p>
                  </div>
                </div>
                <p className="contract-disclaimer">{CONTRACT_DISCLAIMER[lang]}</p>
              </article>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
