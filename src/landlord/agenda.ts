import type { LandlordData } from "./schema";

export type AgendaKind = "viewing" | "tenancyStart" | "tenancyEnd";

interface Location {
  propertyId: string;
  propertyName: string;
  unitId: string;
  unitName: string;
}

export interface AgendaEntry extends Location {
  key: string;
  kind: AgendaKind;
  date: string;
  /** Local time for a viewing; empty for a whole-day tenancy date. */
  time: string;
}

export interface AgendaEnquiries extends Location {
  count: number;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function localDay(date: Date, addDays = 0): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + addDays, 12);
  return String(d.getFullYear()) + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

export function buildAgenda(
  data: LandlordData,
  now: Date,
  days: number,
): { entries: AgendaEntry[]; enquiries: AgendaEnquiries[] } {
  const from = localDay(now);
  const to = localDay(now, days);
  const locations = new Map<string, Location>();
  for (const property of data.properties) {
    for (const unit of property.units) {
      locations.set(unit.id, {
        propertyId: property.id,
        propertyName: property.name,
        unitId: unit.id,
        unitName: unit.name,
      });
    }
  }

  const entries: AgendaEntry[] = [];
  function add(kind: AgendaKind, id: string, unitId: string, date: string, time = "") {
    const location = locations.get(unitId);
    if (!location || !date || date < from || date > to) return;
    entries.push({ ...location, key: kind + ":" + id, kind, date, time });
  }

  for (const viewing of data.viewings) {
    add("viewing", viewing.id, viewing.unitId, viewing.date, viewing.time);
  }
  for (const tenancy of data.tenancies) {
    if (tenancy.status !== "final") continue;
    add("tenancyStart", tenancy.id, tenancy.unitId, tenancy.startDate);
    if (tenancy.endDate) add("tenancyEnd", tenancy.id, tenancy.unitId, tenancy.endDate);
  }

  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  entries.sort(
    (a, b) =>
      compare(a.date, b.date) ||
      compare(a.time, b.time) ||
      compare(a.propertyName, b.propertyName) ||
      compare(a.unitName, b.unitName) ||
      compare(a.key, b.key),
  );

  const counts = new Map<string, number>();
  for (const enquiry of data.enquiries) {
    if (enquiry.status === "new" && locations.has(enquiry.unitId)) {
      counts.set(enquiry.unitId, (counts.get(enquiry.unitId) ?? 0) + 1);
    }
  }
  const enquiries: AgendaEnquiries[] = [];
  for (const [unitId, location] of locations) {
    const count = counts.get(unitId) ?? 0;
    if (count > 0) enquiries.push({ ...location, count });
  }
  return { entries, enquiries };
}
