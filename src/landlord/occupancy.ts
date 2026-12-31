import type { LandlordData, Tenancy, Unit } from "./schema";

export interface OccupancyConflict {
  tenancy: Tenancy;
  unitName: string;
}

function allUnits(data: LandlordData): Unit[] {
  return data.properties.flatMap((property) => property.units);
}

/** Same unit, its parent apartment, or its rooms. Sibling rooms are independent. */
export function relatedUnitIds(data: LandlordData, unitId: string): Set<string> {
  const units = allUnits(data);
  const unit = units.find((item) => item.id === unitId);
  const ids = new Set<string>([unitId]);
  if (!unit) return ids;
  if (unit.parentId) ids.add(unit.parentId);
  for (const other of units) if (other.parentId === unitId) ids.add(other.id);
  return ids;
}

function endOrOpen(endDate: string): string {
  return endDate === "" ? "9999-12-31" : endDate;
}

/** Start and end dates are inclusive. An empty end date stays open. */
export function datesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= endOrOpen(bEnd) && bStart <= endOrOpen(aEnd);
}

export function findTenancyConflicts(
  data: LandlordData,
  candidate: Pick<Tenancy, "id" | "unitId" | "startDate" | "endDate" | "status">,
): OccupancyConflict[] {
  if (candidate.status !== "final") return [];
  const related = relatedUnitIds(data, candidate.unitId);
  const units = allUnits(data);
  return data.tenancies
    .filter(
      (other) =>
        other.id !== candidate.id &&
        other.status === "final" &&
        related.has(other.unitId) &&
        datesOverlap(candidate.startDate, candidate.endDate, other.startDate, other.endDate),
    )
    .map((tenancy) => ({
      tenancy,
      unitName: units.find((unit) => unit.id === tenancy.unitId)?.name ?? tenancy.unitId,
    }));
}

export function conflictMessage(conflicts: OccupancyConflict[]): string {
  return conflicts
    .map((conflict) => {
      const end = conflict.tenancy.endDate === "" ? "open" : conflict.tenancy.endDate;
      return (
        conflict.unitName +
        " (" +
        conflict.tenancy.tenantName +
        ", " +
        conflict.tenancy.startDate +
        " to " +
        end +
        ")"
      );
    })
    .join("; ");
}

export function monthlyTotalCents(
  rentCents: number | null,
  nebenkostenCents: number | null,
): number {
  return (rentCents ?? 0) + (nebenkostenCents ?? 0);
}

export function tenancyIsCurrentOrFuture(tenancy: Tenancy, today: string): boolean {
  if (tenancy.status !== "final") return false;
  return tenancy.endDate === "" || tenancy.endDate >= today;
}

export function conflictingFinalisedTenancies(data: LandlordData): OccupancyConflict[] {
  const found: OccupancyConflict[] = [];
  for (const tenancy of data.tenancies) {
    if (tenancy.status !== "final") continue;
    const conflicts = findTenancyConflicts(data, tenancy);
    if (conflicts.length > 0 && !found.some((item) => item.tenancy.id === tenancy.id)) {
      found.push({ tenancy, unitName: tenancy.unitId });
    }
  }
  return found;
}
