import { formatDay } from "../lib/dates";
import { useId, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { useI18n } from "../i18n/useI18n";
import type { LandlordRepository } from "./db";
import {
  buildListing,
  copyToClipboard,
  LISTING_PORTALS,
  postingNeedsUpdate,
  type ListingLang,
  type ListingPortal,
} from "./listing";
import {
  ENERGY_CERTIFICATE_TYPES,
  newId,
  type DocumentRecord,
  type EnergyCertificate,
  type LandlordData,
  type Property,
  type Unit,
} from "./schema";
import { FormField } from "../components/FormField";

const ENERGY_TYPE_KEY: Record<string, string> = {
  "": "energy.type.none",
  demand: "energy.type.demand",
  consumption: "energy.type.consumption",
};

const PORTAL_KEY: Record<ListingPortal, string> = {
  immoscout24: "listing.portal.immoscout24",
  kleinanzeigen: "listing.portal.kleinanzeigen",
  generic: "listing.portal.generic",
};

const WARNING_KEY: Record<string, string> = {
  "mode-mismatch": "listing.warning.mode-mismatch",
  "energy-missing": "listing.warning.energy-missing",
  "energy-expired": "listing.warning.energy-expired",
};

function todayDay(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** APF-21: energy certificate of a property. */
export function EnergyPanel({
  property,
  repository,
  onDataChange,
}: {
  property: Property;
  repository: LandlordRepository;
  onDataChange: (data: LandlordData) => void;
}) {
  const { t } = useI18n();
  const uid = useId();
  const [draft, setDraft] = useState<EnergyCertificate>(property.energy);
  const [value, setValue] = useState(
    property.energy.finalEnergyValue === null ? "" : String(property.energy.finalEnergyValue),
  );
  const [year, setYear] = useState(
    property.energy.yearBuilt === null ? "" : String(property.energy.yearBuilt),
  );
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent | MouseEvent) {
    event.preventDefault();
    setError(null);
    const parsedValue = value.trim() === "" ? null : Number(value.replace(",", "."));
    const parsedYear = year.trim() === "" ? null : Number(year);
    if (
      (parsedValue !== null && (!Number.isFinite(parsedValue) || parsedValue < 0)) ||
      (parsedYear !== null &&
        (!Number.isInteger(parsedYear) || parsedYear < 1000 || parsedYear > 2200))
    ) {
      setError(t("energy.invalid"));
      return;
    }
    try {
      const data = await repository.saveEnergy(property.id, {
        ...draft,
        finalEnergyValue: parsedValue,
        yearBuilt: parsedYear,
      });
      onDataChange(data);
      setStatus(t("energy.saved"));
    } catch {
      setError(t("energy.saveError"));
    }
  }

  return (
    <section className="panel landlord-form" aria-labelledby={uid}>
      <h2 id={uid}>{t("energy.title")}</h2>
      <div className="field-grid">
        <FormField label={t("energy.type")} htmlFor={uid + "type"}>
          <select
            id={uid + "type"}
            value={draft.type}
            onChange={(e) =>
              setDraft({ ...draft, type: e.target.value as EnergyCertificate["type"] })
            }
          >
            {ENERGY_CERTIFICATE_TYPES.map((type) => (
              <option key={type || "none"} value={type}>
                {ENERGY_TYPE_KEY[type] ? t(ENERGY_TYPE_KEY[type]) : type}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label={t("energy.value")} htmlFor={uid + "value"}>
          <input
            id={uid + "value"}
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </FormField>
        <FormField label={t("energy.heating")} htmlFor={uid + "heating"}>
          <input
            id={uid + "heating"}
            value={draft.heatingSource}
            onChange={(e) => setDraft({ ...draft, heatingSource: e.target.value })}
          />
        </FormField>
        <FormField label={t("energy.year")} htmlFor={uid + "year"}>
          <input
            id={uid + "year"}
            inputMode="numeric"
            value={year}
            onChange={(e) => setYear(e.target.value)}
          />
        </FormField>
        <FormField label={t("energy.class")} htmlFor={uid + "class"}>
          <input
            id={uid + "class"}
            value={draft.efficiencyClass}
            onChange={(e) => setDraft({ ...draft, efficiencyClass: e.target.value })}
          />
        </FormField>
        <FormField label={t("energy.expiry")} htmlFor={uid + "expiry"}>
          <input
            id={uid + "expiry"}
            type="date"
            value={draft.expiryDate}
            onChange={(e) => setDraft({ ...draft, expiryDate: e.target.value })}
          />
        </FormField>
      </div>
      <button type="button" className="btn btn-primary" onClick={(e) => void submit(e)}>
        {t("energy.save")}
      </button>
      {error ? (
        <p className="landlord-error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="landlord-status" role="status" aria-live="polite">
        {status}
      </p>
    </section>
  );
}

/** APF-21: copy-ready listings for one unit. */
export function ListingPanel({
  property,
  unit,
  documents,
  repository,
  onDataChange,
}: {
  property: Property;
  unit: Unit;
  documents: DocumentRecord[];
  repository: LandlordRepository;
  onDataChange: (data: LandlordData) => void;
}) {
  const { t, lang } = useI18n();
  const uid = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [portal, setPortal] = useState<ListingPortal>("immoscout24");
  const [listingLang, setListingLang] = useState<ListingLang>(lang);
  const [includeAddress, setIncludeAddress] = useState(false);
  const [status, setStatus] = useState("");
  const [portalName, setPortalName] = useState("");
  const [link, setLink] = useState("");
  const [postedAt, setPostedAt] = useState("");
  const [photoError, setPhotoError] = useState<string | null>(null);

  const listing = buildListing({ documents }, property, unit, portal, listingLang, {
    includeAddress,
    today: todayDay(),
  });

  async function copy(text: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setStatus(t("listing.copied"));
      return;
    }
    textRef.current?.focus();
    textRef.current?.select();
    setStatus(t("listing.copyFailed"));
  }

  async function downloadPhoto(doc: DocumentRecord) {
    setPhotoError(null);
    try {
      const blob = await repository.getDocumentBlob(doc.id);
      if (!blob) throw new Error("missing");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setPhotoError(t("listing.photoError"));
    }
  }

  async function addPosting(event: FormEvent | MouseEvent) {
    event.preventDefault();
    if (portalName.trim() === "") return;
    try {
      const data = await repository.addListingPosting(unit.id, {
        id: newId(),
        portal: portalName.trim(),
        link: link.trim(),
        postedAt,
        recordedAt: new Date().toISOString(),
      });
      onDataChange(data);
      setPortalName("");
      setLink("");
      setPostedAt("");
      setStatus(t("listing.postingSaved"));
    } catch {
      setStatus(t("listing.postingError"));
    }
  }

  async function removePosting(id: string) {
    try {
      onDataChange(await repository.deleteListingPosting(unit.id, id));
    } catch {
      setStatus(t("listing.postingError"));
    }
  }

  return (
    <section className="panel landlord-section listing-panel" aria-labelledby={uid}>
      <h2 id={uid}>{t("listing.title")}</h2>
      <p className="field-hint landlord-note">{t("listing.localOnly")}</p>

      <div className="field-grid">
        <FormField label={t("listing.portal")} htmlFor={uid + "portal"}>
          <select
            id={uid + "portal"}
            value={portal}
            onChange={(e) => setPortal(e.target.value as ListingPortal)}
          >
            {LISTING_PORTALS.map((p) => (
              <option key={p} value={p}>
                {t(PORTAL_KEY[p] ?? p)}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label={t("listing.language")} htmlFor={uid + "lang"}>
          <select
            id={uid + "lang"}
            value={listingLang}
            onChange={(e) => setListingLang(e.target.value as ListingLang)}
          >
            <option value="de">Deutsch</option>
            <option value="en">English</option>
          </select>
        </FormField>
      </div>
      <label className="landlord-check">
        <input
          type="checkbox"
          checked={includeAddress}
          onChange={(e) => setIncludeAddress(e.target.checked)}
        />{" "}
        {t("listing.includeAddress")}
      </label>

      {listing.warnings.map((w) => (
        <p key={w} className="listing-warning" role="status">
          {t(WARNING_KEY[w] ?? w)}
        </p>
      ))}

      <table className="landlord-table listing-fields">
        <tbody>
          {listing.fields.map((f) => (
            <tr key={f.key}>
              <th scope="row">{f.label}</th>
              <td>{f.value}</td>
              <td>
                <button
                  type="button"
                  className="btn"
                  aria-label={`${t("listing.copyField")}: ${f.label}`}
                  onClick={() => void copy(`${f.label}: ${f.value}`)}
                >
                  {t("listing.copyField")}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="landlord-card">
        <FormField label={t("listing.fullText")} htmlFor={uid + "text"}>
          <textarea id={uid + "text"} ref={textRef} readOnly rows={12} value={listing.text} />
        </FormField>
        <button type="button" className="btn btn-primary" onClick={() => void copy(listing.text)}>
          {t("listing.copyAll")}
        </button>
      </div>
      <div className="landlord-card">
        <h3>{t("listing.photos")}</h3>
        {listing.photos.length === 0 ? (
          <p className="landlord-empty">{t("listing.noPhotos")}</p>
        ) : (
          <ol className="landlord-list listing-photos">
            {listing.photos.map((photo) => (
              <li key={photo.id}>
                {photo.name}{" "}
                <button type="button" className="btn" onClick={() => void downloadPhoto(photo)}>
                  {t("listing.downloadPhoto")}
                </button>
              </li>
            ))}
          </ol>
        )}
        {photoError ? (
          <p className="landlord-error" role="alert">
            {photoError}
          </p>
        ) : null}
      </div>
      <div className="landlord-card">
        <h3>{t("listing.postings")}</h3>
        {unit.listingPostings.length > 0 ? (
          <ul className="landlord-list">
            {unit.listingPostings.map((p) => (
              <li key={p.id}>
                {p.portal}
                {p.postedAt ? ` · ${formatDay(p.postedAt, lang)}` : ""}
                {p.link ? ` · ${p.link}` : ""}
                {postingNeedsUpdate(unit, p) ? (
                  <strong className="listing-warning"> {t("listing.needsUpdate")}</strong>
                ) : null}{" "}
                <button type="button" className="btn" onClick={() => void removePosting(p.id)}>
                  {t("listing.removePosting")}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="landlord-empty">{t("listing.noPostings")}</p>
        )}
        <div className="field-grid">
          <FormField label={t("listing.postingPortal")} htmlFor={uid + "pname"}>
            <input
              id={uid + "pname"}
              value={portalName}
              onChange={(e) => setPortalName(e.target.value)}
            />
          </FormField>
          <FormField label={t("listing.postingLink")} htmlFor={uid + "plink"}>
            <input id={uid + "plink"} value={link} onChange={(e) => setLink(e.target.value)} />
          </FormField>
          <FormField label={t("listing.postingDate")} htmlFor={uid + "pdate"}>
            <input
              id={uid + "pdate"}
              type="date"
              value={postedAt}
              onChange={(e) => setPostedAt(e.target.value)}
            />
          </FormField>
        </div>
        <div className="landlord-actions">
          <button type="button" className="btn btn-primary" onClick={(e) => void addPosting(e)}>
            {t("listing.addPosting")}
          </button>
        </div>
      </div>
      <p className="landlord-status" role="status" aria-live="polite">
        {status}
      </p>
    </section>
  );
}
