import { z } from "zod";

export const UNIT_TYPES = ["apartment", "room", "attic", "basement", "parking", "other"] as const;
export const UNIT_USES = ["residential", "non-residential"] as const;
export type UnitType = (typeof UNIT_TYPES)[number];
export type UnitUse = (typeof UNIT_USES)[number];

const text = z.string().trim().min(1).max(200);
const id = z.string().min(1);

// Loose objects keep fields added by later versions instead of dropping them on save.
export const UnitSchema = z.looseObject({
  id,
  name: text,
  type: z.enum(UNIT_TYPES),
  use: z.enum(UNIT_USES),
  floor: z.string().trim().max(200),
  area: z.number().positive().finite(),
  ownerOccupied: z.boolean(),
  /** The apartment this room belongs to. Only one level of nesting is allowed. */
  parentId: id.nullable(),
});
export type Unit = z.infer<typeof UnitSchema>;

export const PropertyFieldsSchema = z.looseObject({
  id,
  name: text,
  street: text,
  houseNumber: text,
  postalCode: text,
  city: text,
});

export function parentIsValid(units: readonly Unit[], unit: Unit): boolean {
  const children = units.filter((other) => other.parentId === unit.id);
  if (children.length > 0 && unit.type !== "apartment") return false;
  if (unit.parentId === null) return true;
  if (unit.type !== "room" || unit.parentId === unit.id) return false;
  const parent = units.find((other) => other.id === unit.parentId);
  return parent !== undefined && parent.type === "apartment" && parent.parentId === null;
}

export const PropertySchema = PropertyFieldsSchema.extend({
  units: z.array(UnitSchema),
}).superRefine((property, ctx) => {
  const seen = new Set<string>();
  property.units.forEach((unit, index) => {
    if (seen.has(unit.id)) {
      ctx.addIssue({ code: "custom", path: ["units", index, "id"], message: "duplicate-id" });
    }
    seen.add(unit.id);
    if (!parentIsValid(property.units, unit)) {
      ctx.addIssue({
        code: "custom",
        path: ["units", index, "parentId"],
        message: "invalid-parent",
      });
    }
  });
});
export type Property = z.infer<typeof PropertySchema>;
export type PropertyFields = z.infer<typeof PropertyFieldsSchema>;

export const LANDLORD_SCHEMA_VERSION = 1;

export const LandlordDataSchema = z
  .looseObject({
    version: z.literal(LANDLORD_SCHEMA_VERSION),
    properties: z.array(PropertySchema),
  })
  .superRefine((data, ctx) => {
    const properties = new Set<string>();
    const units = new Set<string>();
    for (const property of data.properties) {
      if (properties.has(property.id)) {
        ctx.addIssue({ code: "custom", path: ["properties"], message: "duplicate-id" });
      }
      properties.add(property.id);
      for (const unit of property.units) {
        if (units.has(unit.id)) {
          ctx.addIssue({ code: "custom", path: ["properties"], message: "duplicate-id" });
        }
        units.add(unit.id);
      }
    }
  });
export type LandlordData = z.infer<typeof LandlordDataSchema>;

export function emptyLandlordData(): LandlordData {
  return { version: LANDLORD_SCHEMA_VERSION, properties: [] };
}

/**
 * Brings stored landlord data to the current version. Unknown or damaged data throws, so the
 * repository never overwrites what it could not read.
 */
export function readLandlordData(stored: unknown): LandlordData {
  if (stored === undefined) return emptyLandlordData();
  return LandlordDataSchema.parse(stored);
}

export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/** Accepts a decimal point or a German decimal comma. Returns null for anything else. */
export function parseArea(input: string): number | null {
  const value = input.trim();
  if (!/^\d+(?:[.,]\d+)?$/.test(value)) return null;
  const area = Number(value.replace(",", "."));
  return Number.isFinite(area) && area > 0 ? area : null;
}
