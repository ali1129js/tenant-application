import rules from "../data/rental-rules.json";
import type { Unit } from "./schema";

/** Warmmiete = Kaltmiete plus Nebenkosten, unless the Nebenkosten are included in the Kaltmiete. */
export function warmmieteCents(unit: Unit): number | null {
  if (unit.kaltmieteCents === null) return null;
  if (unit.nebenkostenKind === "included") return unit.kaltmieteCents;
  if (unit.nebenkostenCents === null) return null;
  return unit.kaltmieteCents + unit.nebenkostenCents;
}

/** Residential units: a deposit above the limit (three monthly Kaltmieten, from the data file). */
export function depositTooHigh(unit: Unit): boolean {
  if (unit.use !== rules.deposit.appliesTo) return false;
  if (unit.depositCents === null || unit.kaltmieteCents === null) return false;
  return unit.depositCents > rules.deposit.maxMonthlyKaltmieten * unit.kaltmieteCents;
}

export const DEPOSIT_LIMIT = rules.deposit.maxMonthlyKaltmieten;

export function unitHref(unitId: string): string {
  return window.location.pathname + "?view=landlord&unit=" + encodeURIComponent(unitId);
}

export function landlordHref(): string {
  return window.location.pathname + "?view=landlord";
}
