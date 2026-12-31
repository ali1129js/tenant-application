import { formatDay } from "../lib/dates";
import type { Enquiry, Property, Viewing } from "./schema";

/** Minutes since midnight for "HH:MM". */
function minutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function viewingEndMinutes(viewing: Pick<Viewing, "time" | "durationMinutes">): number {
  return minutes(viewing.time) + viewing.durationMinutes;
}

/** True when two viewings on the same day overlap in time. Touching edges do not overlap. */
export function viewingsOverlap(a: Viewing, b: Viewing): boolean {
  if (a.id === b.id || a.date !== b.date) return false;
  return minutes(a.time) < viewingEndMinutes(b) && minutes(b.time) < viewingEndMinutes(a);
}

/** Other viewings that overlap this one, for a different unit. Same-unit overlaps are not warned. */
export function overlappingOtherUnits(viewing: Viewing, all: readonly Viewing[]): Viewing[] {
  return all.filter((other) => other.unitId !== viewing.unitId && viewingsOverlap(viewing, other));
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Local date-time as an iCalendar floating time (no zone), YYYYMMDDTHHMMSS. */
function icsLocal(date: string, time: string, addMinutes = 0): string {
  const [y, mo, d] = date.split("-").map(Number);
  const start = new Date(y ?? 0, (mo ?? 1) - 1, d ?? 1, 0, minutes(time) + addMinutes);
  return (
    String(start.getFullYear()) +
    pad(start.getMonth() + 1) +
    pad(start.getDate()) +
    "T" +
    pad(start.getHours()) +
    pad(start.getMinutes()) +
    "00"
  );
}

function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function fold(line: string): string {
  if (line.length <= 75) return line;
  const parts: string[] = [];
  let rest = line;
  parts.push(rest.slice(0, 75));
  rest = rest.slice(75);
  while (rest.length) {
    parts.push(" " + rest.slice(0, 74));
    rest = rest.slice(74);
  }
  return parts.join("\r\n");
}

export interface ViewingCalendarText {
  summary: string;
  location: string;
  description: string;
}

/**
 * APF-22: an .ics file for one viewing. It names the unit and place only, never the attendees,
 * so the file can be shared without revealing the other people's details.
 */
export function viewingIcs(
  viewing: Viewing,
  text: ViewingCalendarText,
  stamp = new Date(),
): string {
  const utc =
    String(stamp.getUTCFullYear()) +
    pad(stamp.getUTCMonth() + 1) +
    pad(stamp.getUTCDate()) +
    "T" +
    pad(stamp.getUTCHours()) +
    pad(stamp.getUTCMinutes()) +
    pad(stamp.getUTCSeconds()) +
    "Z";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Demo Wohnen GmbH//Tenant Application//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    "UID:" + viewing.id + "@tenant-application.local",
    "DTSTAMP:" + utc,
    "DTSTART:" + icsLocal(viewing.date, viewing.time),
    "DTEND:" + icsLocal(viewing.date, viewing.time, viewing.durationMinutes),
    "SUMMARY:" + escapeText(text.summary),
    "LOCATION:" + escapeText(text.location),
    "DESCRIPTION:" + escapeText(text.description),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function propertyAddress(property: Property): string {
  return [property.street + " " + property.houseNumber, property.postalCode + " " + property.city]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
}

/** Invitation text for one enquiry. Other attendees are not named. */
export function invitationText(
  enquiry: Pick<Enquiry, "name">,
  viewing: Viewing,
  unitName: string,
  address: string,
  lang: "de" | "en",
): string {
  const when = formatDay(viewing.date, lang) + ", " + viewing.time;
  if (lang === "de") {
    return (
      "Guten Tag " +
      enquiry.name +
      ",\n\nwir laden Sie zur Besichtigung von " +
      unitName +
      (address ? " (" + address + ")" : "") +
      " am " +
      when +
      " Uhr ein.\n\nMit freundlichen Grüßen\nDemo Wohnen GmbH"
    );
  }
  return (
    "Hello " +
    enquiry.name +
    ",\n\nwe invite you to view " +
    unitName +
    (address ? " (" + address + ")" : "") +
    " on " +
    formatDay(viewing.date, lang) +
    " at " +
    viewing.time +
    ".\n\nKind regards\nDemo Wohnen GmbH"
  );
}
