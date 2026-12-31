import { formatDay } from "../lib/dates";
import { useId, useState, type FormEvent } from "react";
import { useI18n } from "../i18n/useI18n";
import { invitationText, overlappingOtherUnits, propertyAddress, viewingIcs } from "./calendar";
import type { LandlordRepository } from "./db";
import { copyToClipboard } from "./listing";
import {
  ENQUIRY_STATUSES,
  newId,
  type Enquiry,
  type EnquiryStatus,
  type LandlordData,
  type Property,
  type Unit,
  type Viewing,
} from "./schema";
import { FormField } from "../components/FormField";

interface EnquiryDraft {
  name: string;
  email: string;
  phone: string;
  portal: string;
  date: string;
  note: string;
  status: EnquiryStatus;
}

const emptyDraft = (): EnquiryDraft => ({
  name: "",
  email: "",
  phone: "",
  portal: "",
  date: new Date().toISOString().slice(0, 10),
  note: "",
  status: "new",
});

function fromEnquiry(enquiry: Enquiry): EnquiryDraft {
  return {
    name: enquiry.name,
    email: enquiry.email,
    phone: enquiry.phone,
    portal: enquiry.portal,
    date: enquiry.date,
    note: enquiry.note,
    status: enquiry.status,
  };
}

/** APF-22: enquiries and viewings for one unit, stored only in this browser. */
export function EnquiriesPanel({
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
  const [draft, setDraft] = useState<EnquiryDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [viewDate, setViewDate] = useState("");
  const [viewTime, setViewTime] = useState("");
  const [duration, setDuration] = useState("30");
  const [picked, setPicked] = useState<string[]>([]);
  const [editingViewing, setEditingViewing] = useState<string | null>(null);
  const [overlap, setOverlap] = useState<string | null>(null);

  const rooms = property.units.filter((other) => other.parentId === unit.id);
  const roomIds = new Set(rooms.map((room) => room.id));
  const own = data.enquiries.filter((enquiry) => enquiry.unitId === unit.id);
  const roomEnquiries =
    unit.type === "apartment"
      ? data.enquiries.filter((enquiry) => roomIds.has(enquiry.unitId))
      : [];
  const viewings = data.viewings
    .filter((viewing) => viewing.unitId === unit.id)
    .slice()
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const unitName = (unitId: string) =>
    property.units.find((other) => other.id === unitId)?.name ??
    data.properties.flatMap((p) => p.units).find((other) => other.id === unitId)?.name ??
    unitId;

  async function saveEnquiry(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    if (!draft.name.trim()) {
      setError(t("enquiry.error.name"));
      return;
    }
    if (!draft.email.trim() && !draft.phone.trim()) {
      setError(t("enquiry.error.contact"));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) {
      setError(t("enquiry.error.date"));
      return;
    }
    const enquiry: Enquiry = {
      id: editingId ?? newId(),
      unitId: unit.id,
      name: draft.name.trim(),
      email: draft.email.trim(),
      phone: draft.phone.trim(),
      portal: draft.portal.trim(),
      date: draft.date,
      note: draft.note.trim(),
      status: draft.status,
    };
    try {
      onDataChange(await repository.saveEnquiry(enquiry));
      setDraft(emptyDraft());
      setEditingId(null);
      setError(null);
      setMessage(t("enquiry.saved"));
    } catch {
      setError(t("landlord.saveError"));
    }
  }

  async function changeStatus(enquiry: Enquiry, status: EnquiryStatus) {
    try {
      onDataChange(await repository.saveEnquiry({ ...enquiry, status }));
    } catch {
      setError(t("landlord.saveError"));
    }
  }

  async function saveViewing(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    setOverlap(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(viewDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(viewTime)) {
      setError(t("viewing.error.when"));
      return;
    }
    const minutes = Number(duration);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 480) {
      setError(t("viewing.error.duration"));
      return;
    }
    const viewing: Viewing = {
      id: editingViewing ?? newId(),
      unitId: unit.id,
      date: viewDate,
      time: viewTime,
      durationMinutes: minutes,
      enquiryIds: picked,
    };
    const clashes = overlappingOtherUnits(viewing, data.viewings);
    try {
      onDataChange(await repository.saveViewing(viewing));
      setEditingViewing(null);
      setPicked([]);
      setError(null);
      setMessage(t("viewing.saved"));
      if (clashes.length) {
        setOverlap(
          t("viewing.overlap", {
            name: clashes.map((other) => unitName(other.unitId)).join(", "),
          }),
        );
      }
    } catch {
      setError(t("landlord.saveError"));
    }
  }

  function downloadViewing(viewing: Viewing) {
    const ics = viewingIcs(viewing, {
      summary: t("viewing.icsSummary", { name: unit.name }),
      location: propertyAddress(property),
      description: t("viewing.icsDescription", { name: unit.name }),
    });
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "viewing-" + viewing.date + "-" + viewing.time.replace(":", "") + ".ics";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function copyInvitation(viewing: Viewing) {
    const first = data.enquiries.find((enquiry) => viewing.enquiryIds.includes(enquiry.id));
    const text = invitationText(
      { name: first?.name ?? "" },
      viewing,
      unit.name,
      propertyAddress(property),
      lang,
    );
    const ok = await copyToClipboard(text);
    setMessage(ok ? t("viewing.copied") : t("viewing.copyFailed"));
  }

  const STATUS_KEY: Record<EnquiryStatus, string> = {
    new: "enquiry.status.new",
    viewingScheduled: "enquiry.status.viewingScheduled",
    viewed: "enquiry.status.viewed",
    closed: "enquiry.status.closed",
  };
  const statusLabel = (status: EnquiryStatus) => t(STATUS_KEY[status]);

  function enquiryRow(enquiry: Enquiry, roomLabel?: string) {
    return (
      <li key={enquiry.id} className="enquiry-row">
        <p>
          <strong>{enquiry.name}</strong>
          {roomLabel ? <span className="muted"> ({roomLabel})</span> : null}
          {" · "}
          {statusLabel(enquiry.status)}
        </p>
        <p className="small">
          {[enquiry.email, enquiry.phone, enquiry.portal, formatDay(enquiry.date, lang)]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {enquiry.note ? <p className="small">{enquiry.note}</p> : null}
        <div className="landlord-actions">
          <FormField label={t("enquiry.status")}>
            <select
              aria-label={t("enquiry.statusFor", { name: enquiry.name })}
              value={enquiry.status}
              onChange={(event) => void changeStatus(enquiry, event.target.value as EnquiryStatus)}
            >
              {ENQUIRY_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {statusLabel(status)}
                </option>
              ))}
            </select>
          </FormField>
          {enquiry.unitId === unit.id ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setEditingId(enquiry.id);
                setDraft(fromEnquiry(enquiry));
                setError(null);
              }}
            >
              {t("enquiry.edit")}
            </button>
          ) : null}
        </div>
      </li>
    );
  }

  return (
    <section className="panel landlord-section" aria-labelledby={uid + "enquiries"}>
      <h2 id={uid + "enquiries"}>{t("enquiry.title")}</h2>
      <p className="field-hint landlord-note" role="note">
        {t("enquiry.privacy")}
      </p>

      <div className="landlord-card">
        <h3>{t("enquiry.list")}</h3>
        {own.length === 0 ? (
          <p className="landlord-empty">{t("enquiry.none")}</p>
        ) : (
          <ul className="landlord-list">{own.map((e) => enquiryRow(e))}</ul>
        )}
      </div>
      {unit.type === "apartment" && rooms.length > 0 ? (
        <div className="landlord-card">
          <h3>{t("enquiry.roomList")}</h3>
          {roomEnquiries.length === 0 ? (
            <p className="landlord-empty">{t("enquiry.noRoomEnquiries")}</p>
          ) : (
            <ul className="landlord-list">
              {roomEnquiries.map((enquiry) => enquiryRow(enquiry, unitName(enquiry.unitId)))}
            </ul>
          )}
        </div>
      ) : null}

      <form
        className="landlord-card landlord-form"
        onSubmit={(event) => void saveEnquiry(event)}
        noValidate
      >
        <h3>{editingId ? t("enquiry.editTitle") : t("enquiry.add")}</h3>
        <div className="field-grid">
          <FormField label={t("enquiry.name")}>
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </FormField>
          <FormField label={t("enquiry.email")}>
            <input
              type="email"
              value={draft.email}
              onChange={(e) => setDraft({ ...draft, email: e.target.value })}
            />
          </FormField>
          <FormField label={t("enquiry.phone")}>
            <input
              type="tel"
              value={draft.phone}
              onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
            />
          </FormField>
          <FormField label={t("enquiry.portal")}>
            <input
              value={draft.portal}
              onChange={(e) => setDraft({ ...draft, portal: e.target.value })}
            />
          </FormField>
          <FormField label={t("enquiry.date")}>
            <input
              type="date"
              value={draft.date}
              onChange={(e) => setDraft({ ...draft, date: e.target.value })}
            />
          </FormField>
          <FormField label={t("enquiry.status")}>
            <select
              value={draft.status}
              onChange={(e) => setDraft({ ...draft, status: e.target.value as EnquiryStatus })}
            >
              {ENQUIRY_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {statusLabel(status)}
                </option>
              ))}
            </select>
          </FormField>
        </div>
        <FormField className="field-full" label={t("enquiry.note")}>
          <textarea
            value={draft.note}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            rows={3}
          />
        </FormField>
        <div className="landlord-actions">
          <button type="submit" className="btn btn-primary">
            {editingId ? t("enquiry.saveEdit") : t("enquiry.save")}
          </button>
          {editingId ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setEditingId(null);
                setDraft(emptyDraft());
              }}
            >
              {t("enquiry.cancel")}
            </button>
          ) : null}
        </div>
      </form>

      <div className="landlord-card">
        <h3>{t("viewing.title")}</h3>
        {viewings.length === 0 ? (
          <p className="landlord-empty">{t("viewing.none")}</p>
        ) : (
          <ul className="landlord-list">
            {viewings.map((viewing) => (
              <li key={viewing.id}>
                <p>
                  <strong>
                    {formatDay(viewing.date, lang)} {viewing.time}
                  </strong>{" "}
                  ({viewing.durationMinutes} {t("viewing.minutes")})
                </p>
                <p className="small">
                  {viewing.enquiryIds
                    .map((id) => data.enquiries.find((enquiry) => enquiry.id === id)?.name)
                    .filter(Boolean)
                    .join(", ") || t("viewing.noAttendees")}
                </p>
                <div className="landlord-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void copyInvitation(viewing)}
                  >
                    {t("viewing.copyInvite")}
                  </button>
                  <button type="button" className="btn" onClick={() => downloadViewing(viewing)}>
                    {t("viewing.downloadIcs")}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setEditingViewing(viewing.id);
                      setViewDate(viewing.date);
                      setViewTime(viewing.time);
                      setDuration(String(viewing.durationMinutes));
                      setPicked(viewing.enquiryIds);
                    }}
                  >
                    {t("viewing.edit")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {overlap ? (
          <p role="status" className="unit-warning">
            {overlap}
          </p>
        ) : null}
      </div>
      <form
        className="landlord-card landlord-form"
        onSubmit={(event) => void saveViewing(event)}
        noValidate
      >
        <h3>{editingViewing ? t("viewing.editTitle") : t("viewing.add")}</h3>
        <div className="field-grid">
          <FormField label={t("viewing.date")}>
            <input type="date" value={viewDate} onChange={(e) => setViewDate(e.target.value)} />
          </FormField>
          <FormField label={t("viewing.time")}>
            <input type="time" value={viewTime} onChange={(e) => setViewTime(e.target.value)} />
          </FormField>
          <FormField className="field-short" label={t("viewing.duration")}>
            <input
              type="number"
              min={5}
              max={480}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            />
          </FormField>
        </div>
        <fieldset className="landlord-choices">
          <legend>{t("viewing.attendees")}</legend>
          {own.length === 0 ? <p className="landlord-empty">{t("enquiry.none")}</p> : null}
          {own.map((enquiry) => (
            <label key={enquiry.id} className="landlord-check">
              <input
                type="checkbox"
                checked={picked.includes(enquiry.id)}
                onChange={(event) =>
                  setPicked((current) =>
                    event.target.checked
                      ? [...current, enquiry.id]
                      : current.filter((id) => id !== enquiry.id),
                  )
                }
              />
              {enquiry.name}
            </label>
          ))}
        </fieldset>
        <div className="landlord-actions">
          <button type="submit" className="btn btn-primary">
            {t("viewing.save")}
          </button>
        </div>
      </form>

      {error ? (
        <p role="alert" className="landlord-error">
          {error}
        </p>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
    </section>
  );
}
