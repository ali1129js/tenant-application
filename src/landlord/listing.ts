import templates from "../data/listing-templates.json";
import { listingPhotosForOwner } from "./schema";
import type {
  DocumentRecord,
  EnergyCertificate,
  LandlordData,
  ListingPosting,
  Property,
  Unit,
} from "./schema";

/** APF-21: copy-ready listing text. Nothing here makes a network request. */
export const LISTING_PORTALS = ["immoscout24", "kleinanzeigen", "generic"] as const;
export type ListingPortal = (typeof LISTING_PORTALS)[number];
export type ListingLang = "de" | "en";

type Labels = Record<keyof (typeof templates.labels)["de"], string>;

export interface ListingField {
  key: string;
  label: string;
  value: string;
}

export interface Listing {
  portal: ListingPortal;
  lang: ListingLang;
  kind: "whole" | "room";
  fields: ListingField[];
  text: string;
  warnings: ListingWarning[];
  photos: DocumentRecord[];
}

export type ListingWarning = "mode-mismatch" | "energy-missing" | "energy-expired";

export function portalHint(portal: ListingPortal, lang: ListingLang): string {
  return templates.portalHints[portal][lang];
}

function money(cents: number | null, lang: ListingLang, onRequest: string): string {
  if (cents === null) return onRequest;
  return (cents / 100).toLocaleString(lang === "de" ? "de-DE" : "en-GB", {
    style: "currency",
    currency: "EUR",
  });
}

function day(value: string, lang: ListingLang): string {
  if (!value) return "";
  const [y, m, d] = value.split("-");
  return lang === "de" ? `${d}.${m}.${y}` : `${d}/${m}/${y}`;
}

export function energyProblems(energy: EnergyCertificate, today: string): ListingWarning[] {
  const out: ListingWarning[] = [];
  if (
    energy.type === "" ||
    energy.finalEnergyValue === null ||
    energy.heatingSource === "" ||
    energy.yearBuilt === null
  ) {
    out.push("energy-missing");
  }
  if (energy.expiryDate !== "" && energy.expiryDate < today) out.push("energy-expired");
  return out;
}

/** A room listing that the apartment prefers to advertise as a whole, or the reverse. */
export function advertisingModeMismatch(property: Property, unit: Unit): boolean {
  if (unit.type === "room" && unit.parentId !== null) {
    const parent = property.units.find((u) => u.id === unit.parentId);
    return parent !== undefined && parent.advertisingMode === "whole";
  }
  if (unit.type === "apartment") return unit.advertisingMode === "rooms";
  return false;
}

export function buildListing(
  data: Pick<LandlordData, "documents">,
  property: Property,
  unit: Unit,
  portal: ListingPortal,
  lang: ListingLang,
  options: { includeAddress: boolean; today: string },
): Listing {
  const l: Labels = templates.labels[lang];
  const parent =
    unit.type === "room" && unit.parentId !== null
      ? property.units.find((u) => u.id === unit.parentId)
      : undefined;
  const kind: "whole" | "room" = unit.type === "room" ? "room" : "whole";
  const fields: ListingField[] = [];
  const add = (key: string, label: string, value: string) => {
    if (value !== "") fields.push({ key, label, value });
  };

  const title =
    kind === "room"
      ? `${l.room}: ${unit.name}${parent ? ` (${parent.name})` : ""}`
      : `${l.wholeApartment}: ${unit.name}`;
  add("title", l.title, title);
  const location = options.includeAddress
    ? `${property.street} ${property.houseNumber}, ${property.postalCode} ${property.city}`
    : `${property.postalCode} ${property.city}`;
  add("location", l.location, location);
  add(
    "area",
    l.area,
    `${unit.area.toLocaleString(lang === "de" ? "de-DE" : "en-GB", { maximumFractionDigits: 2 })} m²`,
  );
  if (parent) add("partOf", l.partOf, parent.name);
  const shared = unit.sharedFacilities || parent?.sharedFacilities || "";
  if (kind === "room") add("shared", l.shared, shared);
  else add("shared", l.shared, unit.sharedFacilities);

  // A whole apartment and a room each use their own prices.
  add("kaltmiete", l.kaltmiete, money(unit.kaltmieteCents, lang, l.onRequest));
  const nk =
    unit.nebenkostenKind === "included"
      ? l.included
      : `${money(unit.nebenkostenCents, lang, l.onRequest)} (${unit.nebenkostenKind === "flat" ? l.flat : l.advance})`;
  add("nebenkosten", l.nebenkosten, nk);
  if (
    unit.kaltmieteCents !== null &&
    unit.nebenkostenCents !== null &&
    unit.nebenkostenKind !== "included"
  ) {
    add(
      "warmmiete",
      l.warmmiete,
      money(unit.kaltmieteCents + unit.nebenkostenCents, lang, l.onRequest),
    );
  }
  add("deposit", l.deposit, money(unit.depositCents, lang, l.onRequest));
  add("available", l.available, day(unit.availableFrom, lang));
  add("furnishing", l.furnishing, unit.furnishing);

  const e = property.energy;
  const energyParts = [
    e.type ? `${l.energyType}: ${e.type === "demand" ? l.demand : l.consumption}` : "",
    e.finalEnergyValue !== null
      ? `${l.energyValue}: ${e.finalEnergyValue.toLocaleString(lang === "de" ? "de-DE" : "en-GB")} kWh/(m²·a)`
      : "",
    e.heatingSource ? `${l.energyHeating}: ${e.heatingSource}` : "",
    e.yearBuilt !== null ? `${l.energyYear}: ${e.yearBuilt}` : "",
    e.efficiencyClass ? `${l.energyClass}: ${e.efficiencyClass}` : "",
    e.expiryDate ? `${l.energyExpiry} ${day(e.expiryDate, lang)}` : "",
  ].filter(Boolean);
  add("energy", l.energy, energyParts.join("; "));

  const photos = listingPhotosForOwner(data, "unit", unit.id);
  const lines = [portalHint(portal, lang), ...fields.map((f) => `${f.label}: ${f.value}`)];
  if (photos.length > 0) lines.push(`${l.photos}: ${photos.map((p) => p.name).join(", ")}`);

  const warnings: ListingWarning[] = [];
  if (advertisingModeMismatch(property, unit)) warnings.push("mode-mismatch");
  warnings.push(...energyProblems(e, options.today));

  return { portal, lang, kind, fields, text: lines.join("\n"), warnings, photos };
}

/** A recorded posting needs an update when the listing details changed after it was recorded. */
export function postingNeedsUpdate(unit: Unit, posting: ListingPosting): boolean {
  return unit.listingChangedAt !== "" && unit.listingChangedAt > posting.recordedAt;
}

/** Copies text. Returns false when the browser refuses, so the caller can select it for manual copying. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
