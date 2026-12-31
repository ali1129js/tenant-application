import categoriesJson from "../data/cost-categories.json";
import type { CostBill, LandlordData, Property, Tenancy, Unit } from "./schema";

export interface CostCategory {
  id: string;
  group: "operating" | "administration" | "repairs";
  en: string;
  de: string;
}

export const COST_CATEGORIES = categoriesJson.categories as CostCategory[];

export function categoryIsChargeable(categoryId: string): boolean {
  const category = COST_CATEGORIES.find((item) => item.id === categoryId);
  return category?.group === "operating";
}

function daysInclusive(start: string, end: string): string[] {
  const days: string[] = [];
  const cursor = new Date(start + "T00:00:00Z");
  const last = new Date(end + "T00:00:00Z");
  while (cursor <= last && days.length < 800) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

function activeOn(tenancy: Tenancy, day: string): boolean {
  if (tenancy.status !== "final") return false;
  if (tenancy.startDate > day) return false;
  return tenancy.endDate === "" || tenancy.endDate >= day;
}

function topLevel(property: Property): Unit[] {
  return property.units.filter((unit) => unit.parentId === null);
}

function roomsOf(property: Property, apartmentId: string): Unit[] {
  return property.units.filter((unit) => unit.parentId === apartmentId);
}

/** Largest remainder rounding so the parts add up to the total. */
export function splitCents(total: number, weights: number[]): number[] {
  const sum = weights.reduce((acc, weight) => acc + weight, 0);
  if (sum <= 0 || weights.length === 0) return weights.map(() => 0);
  const raw = weights.map((weight) => (total * weight) / sum);
  const floors = raw.map((value) => Math.floor(value));
  let left = total - floors.reduce((acc, value) => acc + value, 0);
  const order = raw
    .map((value, index) => ({ index, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac);
  const result = [...floors];
  for (const item of order) {
    if (left <= 0) break;
    result[item.index] = (result[item.index] ?? 0) + 1;
    left -= 1;
  }
  return result;
}

export interface StatementLine {
  tenancyId: string | null;
  unitId: string;
  unitName: string;
  tenantName: string;
  shareCents: number;
  advanceCents: number;
  balanceCents: number;
  flatRate: boolean;
  owner: boolean;
}

export interface DraftStatement {
  periodStart: string;
  periodEnd: string;
  deadline: string;
  billCents: number;
  lines: StatementLine[];
}

function deadlineAfter(periodEnd: string): string {
  const date = new Date(periodEnd + "T00:00:00Z");
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  return date.toISOString().slice(0, 10);
}

function overlapDays(tenancy: Tenancy, start: string, end: string): number {
  return daysInclusive(start, end).filter((day) => activeOn(tenancy, day)).length;
}

export function buildDraftStatement(
  data: LandlordData,
  property: Property,
  periodStart: string,
  periodEnd: string,
): DraftStatement {
  const days = daysInclusive(periodStart, periodEnd);
  const bills = data.costBills.filter(
    (bill) =>
      bill.propertyId === property.id &&
      categoryIsChargeable(bill.category) &&
      bill.periodStart <= periodEnd &&
      bill.periodEnd >= periodStart,
  );
  const billCents = bills.reduce((sum, bill) => sum + bill.amountCents, 0);
  const tops = topLevel(property);
  const areaWeights = tops.map((unit) => unit.area);
  const shares = new Map<string, number>();
  const owners = new Map<string, number>();

  const add = (map: Map<string, number>, key: string, cents: number) => {
    map.set(key, (map.get(key) ?? 0) + cents);
  };

  for (const bill of bills) {
    const overlapStart = bill.periodStart > periodStart ? bill.periodStart : periodStart;
    const overlapEnd = bill.periodEnd < periodEnd ? bill.periodEnd : periodEnd;
    const billDays = daysInclusive(overlapStart, overlapEnd);
    if (billDays.length === 0 || days.length === 0) continue;
    const topShares = splitCents(bill.amountCents, areaWeights);
    tops.forEach((unit, index) => {
      const unitShare = topShares[index] ?? 0;
      const perDay = splitCents(
        unitShare,
        billDays.map(() => 1),
      );
      billDays.forEach((day, dayIndex) => {
        const dayCents = perDay[dayIndex] ?? 0;
        const rooms = roomsOf(property, unit.id);
        const roomTenancies = rooms.flatMap((room) =>
          data.tenancies.filter((tenancy) => tenancy.unitId === room.id && activeOn(tenancy, day)),
        );
        const whole = data.tenancies.find(
          (tenancy) => tenancy.unitId === unit.id && activeOn(tenancy, day),
        );
        if (roomTenancies.length > 0 && rooms.length > 0) {
          const roomArea = rooms.reduce((sum, room) => sum + room.area, 0);
          const shared = Math.max(0, unit.area - roomArea);
          const weights = rooms.map(
            (room) => room.area + (roomArea > 0 ? (shared * room.area) / roomArea : 0),
          );
          const parts = splitCents(dayCents, weights);
          rooms.forEach((room, roomIndex) => {
            const part = parts[roomIndex] ?? 0;
            const tenancy = data.tenancies.find(
              (item) => item.unitId === room.id && activeOn(item, day),
            );
            if (tenancy) add(shares, tenancy.id, part);
            else add(owners, unit.id, part);
          });
        } else if (whole) {
          add(shares, whole.id, dayCents);
        } else {
          add(owners, unit.id, dayCents);
        }
      });
    });
  }

  const lines: StatementLine[] = [];
  for (const tenancy of data.tenancies) {
    const unit = property.units.find((item) => item.id === tenancy.unitId);
    if (!unit || tenancy.status !== "final") continue;
    const share = shares.get(tenancy.id) ?? 0;
    const daysActive = overlapDays(tenancy, periodStart, periodEnd);
    if (share === 0 && daysActive === 0) continue;
    const monthly = tenancy.nebenkostenCents ?? 0;
    const advance = Math.round((monthly * daysActive * 12) / 365);
    const flatRate = unit.nebenkostenKind === "flat" || unit.nebenkostenKind === "included";
    lines.push({
      tenancyId: tenancy.id,
      unitId: unit.id,
      unitName: unit.name,
      tenantName: tenancy.tenantName,
      shareCents: share,
      advanceCents: advance,
      balanceCents: share - advance,
      flatRate,
      owner: false,
    });
  }
  for (const [unitId, share] of owners) {
    const unit = property.units.find((item) => item.id === unitId);
    lines.push({
      tenancyId: null,
      unitId,
      unitName: unit?.name ?? unitId,
      tenantName: "Owner",
      shareCents: share,
      advanceCents: 0,
      balanceCents: share,
      flatRate: false,
      owner: true,
    });
  }
  return {
    periodStart,
    periodEnd,
    deadline: deadlineAfter(periodEnd),
    billCents,
    lines,
  };
}

export function statementForTenant(statement: DraftStatement, tenancyId: string): DraftStatement {
  return { ...statement, lines: statement.lines.filter((line) => line.tenancyId === tenancyId) };
}

export type { CostBill };
