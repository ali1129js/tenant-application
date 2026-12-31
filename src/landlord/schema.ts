import { z } from "zod";

export const UNIT_TYPES = ["apartment", "room", "attic", "basement", "parking", "other"] as const;
export const UNIT_USES = ["residential", "non-residential"] as const;
export type UnitType = (typeof UNIT_TYPES)[number];
export type UnitUse = (typeof UNIT_USES)[number];

/** APF-18: how the Nebenkosten are charged. */
export const NEBENKOSTEN_KINDS = ["advance", "flat", "included"] as const;
export type NebenkostenKind = (typeof NEBENKOSTEN_KINDS)[number];

/** APF-18: whether an apartment is advertised as a whole or room by room. */
export const ADVERTISING_MODES = ["whole", "rooms"] as const;
export type AdvertisingMode = (typeof ADVERTISING_MODES)[number];

const text = z.string().trim().min(1).max(200);
const id = z.string().min(1);
/** Money is stored as integer cents. null means "not entered yet". */
const cents = z.number().int().nonnegative().max(1_000_000_000).nullable();

const optionalDay = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);

/** APF-21: a portal where a listing was posted, with its link and posting date. */
export const ListingPostingSchema = z.looseObject({
  id,
  portal: z.string().trim().min(1).max(100),
  link: z.string().trim().max(500).default(""),
  postedAt: optionalDay.default(""),
  recordedAt: z.string().min(1),
});
export type ListingPosting = z.infer<typeof ListingPostingSchema>;

export const ENERGY_CERTIFICATE_TYPES = ["", "demand", "consumption"] as const;
export type EnergyCertificateType = (typeof ENERGY_CERTIFICATE_TYPES)[number];

/** APF-21: the energy certificate of a property. */
export const EnergyCertificateSchema = z.looseObject({
  type: z.enum(ENERGY_CERTIFICATE_TYPES).default(""),
  finalEnergyValue: z.number().nonnegative().finite().nullable().default(null),
  heatingSource: z.string().trim().max(200).default(""),
  yearBuilt: z.number().int().min(1000).max(2200).nullable().default(null),
  efficiencyClass: z.string().trim().max(10).default(""),
  expiryDate: optionalDay.default(""),
});
export type EnergyCertificate = z.infer<typeof EnergyCertificateSchema>;

export function emptyEnergyCertificate(): EnergyCertificate {
  return EnergyCertificateSchema.parse({});
}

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
  // APF-18 unit file. Defaults give units saved by APF-17 empty values.
  code: z.string().trim().max(50).default(""),
  kaltmieteCents: cents.default(null),
  nebenkostenKind: z.enum(NEBENKOSTEN_KINDS).default("advance"),
  nebenkostenCents: cents.default(null),
  depositCents: cents.default(null),
  availableFrom: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/)
    .default(""),
  furnishing: z.string().trim().max(200).default(""),
  sharedFacilities: z.string().trim().max(2000).default(""),
  privateNotes: z.string().trim().max(5000).default(""),
  advertisingMode: z.enum(ADVERTISING_MODES).default("whole"),
  archived: z.boolean().default(false),
  // APF-21: portal postings recorded by the landlord, and when listing details last changed.
  listingPostings: z.array(ListingPostingSchema).default([]),
  listingChangedAt: z.string().default(""),
});
export type Unit = z.infer<typeof UnitSchema>;
/** What callers may pass: the APF-18 unit file fields are optional and get their defaults. */
export type UnitInput = z.input<typeof UnitSchema>;

/** The editable part of a unit file (APF-18). */
export type UnitFileFields = Pick<
  Unit,
  | "code"
  | "kaltmieteCents"
  | "nebenkostenKind"
  | "nebenkostenCents"
  | "depositCents"
  | "availableFrom"
  | "furnishing"
  | "sharedFacilities"
  | "privateNotes"
  | "advertisingMode"
>;

export const PropertyFieldsSchema = z.looseObject({
  id,
  name: text,
  street: text,
  houseNumber: text,
  postalCode: text,
  city: text,
  bundesland: z.string().trim().max(80).default(""),
  houseRules: z.string().trim().max(10000).default(""),
  energy: EnergyCertificateSchema.default(emptyEnergyCertificate),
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
export type PropertyFields = z.input<typeof PropertyFieldsSchema>;

export const ENQUIRY_STATUSES = ["new", "viewingScheduled", "viewed", "closed"] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** APF-22: an enquiry about one unit. Only contact details needed to answer it. */
export const EnquirySchema = z.looseObject({
  id,
  unitId: id,
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().max(200).default(""),
  phone: z.string().trim().max(80).default(""),
  portal: z.string().trim().max(120).default(""),
  date: isoDate,
  note: z.string().trim().max(2000).default(""),
  status: z.enum(ENQUIRY_STATUSES).default("new"),
});
export type Enquiry = z.infer<typeof EnquirySchema>;

/** APF-22: a viewing of one unit, optionally with several enquiries for that unit. */
export const ViewingSchema = z.looseObject({
  id,
  unitId: id,
  date: isoDate,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMinutes: z.number().int().min(5).max(480).default(30),
  enquiryIds: z.array(id).default([]),
});
export type Viewing = z.infer<typeof ViewingSchema>;

const draftText = z.string().max(500);

/** APF-23: the answers of an application, as typed in the three-step form. */
export const ApplicationAnswersSchema = z.looseObject({
  firstName: draftText.default(""),
  lastName: draftText.default(""),
  email: draftText.default(""),
  phone: draftText.default(""),
  incomeBracket: draftText.default(""),
  street: draftText.default(""),
  houseNumber: draftText.default(""),
  postalCode: draftText.default(""),
  city: draftText.default(""),
});

/** APF-23: an application submitted for one rental unit. */
export const UnitApplicationSchema = z.looseObject({
  id,
  unitId: id,
  submittedAt: z.string().min(1),
  chosen: z.boolean().default(false),
  answers: ApplicationAnswersSchema,
});
export type UnitApplication = z.infer<typeof UnitApplicationSchema>;

/** APF-23: one unfinished application draft per unit. */
export const UnitDraftSchema = z.looseObject({
  unitId: id,
  data: ApplicationAnswersSchema,
  savedAt: z.string().min(1),
});
export type UnitDraft = z.infer<typeof UnitDraftSchema>;

export const DEPOSIT_KINDS = ["none", "fixed", "agreed"] as const;
export const DepositKindSchema = z.enum(DEPOSIT_KINDS);
export type DepositKind = z.infer<typeof DepositKindSchema>;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const CONTRACT_TEMPLATE_IDS = ["apartment", "room", "storage"] as const;
export const ContractTemplateIdSchema = z.enum(CONTRACT_TEMPLATE_IDS);
export type ContractTemplateId = z.infer<typeof ContractTemplateIdSchema>;

/** APF-28: landlord profile entered once and reused across rental contracts. */
export const LandlordProfileSchema = z.looseObject({
  name: z.string().trim().max(200).default(""),
  street: z.string().trim().max(200).default(""),
  houseNumber: z.string().trim().max(50).default(""),
  postalCode: z.string().trim().max(30).default(""),
  city: z.string().trim().max(200).default(""),
  bundesland: z.string().trim().max(80).default(""),
  email: z.string().trim().max(200).default(""),
  phone: z.string().trim().max(80).default(""),
  iban: z.string().trim().max(60).default(""),
  bic: z.string().trim().max(30).default(""),
  bankName: z.string().trim().max(200).default(""),
});
export type LandlordProfile = z.infer<typeof LandlordProfileSchema>;

export function emptyLandlordProfile(): LandlordProfile {
  return LandlordProfileSchema.parse({});
}

/** APF-27: suggested reusable attachment types at property level. */
export const ATTACHMENT_TYPES = [
  "house_rules",
  "termination_info",
  "cleaning",
  "energy_costs",
  "waste_separation",
  "water_limescale",
  "nebenkosten",
  "comparative_rents",
  "inventory",
  "other",
] as const;
export const AttachmentTypeSchema = z.enum(ATTACHMENT_TYPES);
export type AttachmentType = z.infer<typeof AttachmentTypeSchema>;

export const PropertyAttachmentSchema = z.looseObject({
  id,
  propertyId: id,
  type: AttachmentTypeSchema.default("other"),
  title: text,
  source: z.enum(["text", "file"]).default("text"),
  bodyText: z.string().trim().max(20000).default(""),
  documentId: id.nullable().default(null),
  updatedAt: z.string().min(1),
});
export type PropertyAttachment = z.infer<typeof PropertyAttachmentSchema>;

export const InventoryItemSchema = z.looseObject({
  id,
  propertyId: id,
  /** null means shared area of the property; otherwise the unit or room this item belongs to. */
  unitId: id.nullable().default(null),
  scope: z.enum(["unit", "shared"]).default("unit"),
  name: text,
  quantity: z.number().int().min(1).max(999).default(1),
  condition: z.string().trim().max(500).default(""),
  photoDocumentId: id.nullable().default(null),
});
export type InventoryItem = z.infer<typeof InventoryItemSchema>;

export const TenancyAttachmentSelectionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("property"), attachmentId: id }),
  z.object({ kind: z.literal("generated_nebenkosten") }),
  z.object({ kind: z.literal("generated_inventory") }),
]);
export type TenancyAttachmentSelection = z.infer<typeof TenancyAttachmentSelectionSchema>;

export const ContractAttachmentSnapshotSchema = z.looseObject({
  number: z.number().int().positive(),
  kind: z.enum(["property", "generated_nebenkosten", "generated_inventory"]),
  type: AttachmentTypeSchema.default("other"),
  titleDe: z.string().min(1),
  titleEn: z.string().min(1),
  source: z.enum(["text", "file", "generated"]),
  bodyDe: z.string().default(""),
  bodyEn: z.string().default(""),
  fileName: z.string().default(""),
  documentId: id.nullable().default(null),
});
export type ContractAttachmentSnapshot = z.infer<typeof ContractAttachmentSnapshotSchema>;

export const ContractClauseSchema = z.looseObject({
  heading: z.string().min(1),
  body: z.string(),
});
export type ContractClause = z.infer<typeof ContractClauseSchema>;

/** APF-28: immutable snapshot frozen when a tenancy is finalised (or generated once retroactively). */
export const ContractSnapshotSchema = z.looseObject({
  snapshotVersion: z.number().int().positive().default(1),
  templateId: ContractTemplateIdSchema,
  templateVersion: z.string().min(1),
  generatedAt: z.string().min(1),
  retroactive: z.boolean().default(false),
  bundesland: z.string().default(""),
  landlord: LandlordProfileSchema,
  property: z.looseObject({
    name: z.string(),
    street: z.string(),
    houseNumber: z.string(),
    postalCode: z.string(),
    city: z.string(),
    houseRules: z.string().default(""),
  }),
  unit: z.looseObject({
    id: z.string(),
    name: z.string(),
    type: z.enum(UNIT_TYPES),
    use: z.enum(UNIT_USES),
    floor: z.string(),
    area: z.number(),
    furnishing: z.string().default(""),
    sharedFacilities: z.string().default(""),
    roomNames: z.array(z.string()).default([]),
    parentApartmentName: z.string().nullable().default(null),
  }),
  tenancy: z.looseObject({
    id: z.string(),
    tenantName: z.string(),
    tenantAddress: z.string().default(""),
    tenantEmail: z.string().default(""),
    tenantPhone: z.string().default(""),
    startDate: z.string(),
    endDate: z.string().default(""),
    rentCents: cents.default(null),
    nebenkostenKind: z.enum(NEBENKOSTEN_KINDS).default("advance"),
    nebenkostenCents: cents.default(null),
    depositKind: DepositKindSchema.default("none"),
    depositCents: cents.default(null),
    occupants: z.number().int().min(1).max(50).default(1),
    initialCondition: z.string().default(""),
    handoverTime: z.string().default(""),
    returnTime: z.string().default(""),
    paymentDueDay: z.number().int().min(1).max(31).default(3),
    includedNebenkosten: z.string().default(""),
    parkingIncluded: z.boolean().default(false),
    individualAgreements: z.string().default(""),
  }),
  clausesDe: z.array(ContractClauseSchema),
  clausesEn: z.array(ContractClauseSchema),
  attachments: z.array(ContractAttachmentSnapshotSchema).default([]),
});
export type ContractSnapshot = z.infer<typeof ContractSnapshotSchema>;

/** APF-24 & APF-28: a tenancy draft or a finalised tenancy for one rental unit. */
export const TenancySchema = z.looseObject({
  id,
  unitId: id,
  applicationId: id.nullable().default(null),
  tenantName: z.string().trim().min(1).max(200),
  tenantAddress: z.string().trim().max(500).default(""),
  tenantEmail: z.string().trim().max(200).default(""),
  tenantPhone: z.string().trim().max(80).default(""),
  startDate: day,
  endDate: z.union([z.literal(""), day]).default(""),
  rentCents: cents.default(null),
  nebenkostenCents: cents.default(null),
  depositKind: DepositKindSchema.default("none"),
  depositCents: cents.default(null),
  occupants: z.number().int().min(1).max(50).default(1),
  initialCondition: z.string().trim().max(2000).default(""),
  handoverTime: z.string().trim().max(40).default(""),
  returnTime: z.string().trim().max(40).default(""),
  paymentDueDay: z.number().int().min(1).max(31).default(3),
  includedNebenkosten: z.string().trim().max(2000).default(""),
  parkingIncluded: z.boolean().default(false),
  contractTemplate: ContractTemplateIdSchema.optional(),
  individualAgreements: z.string().trim().max(5000).default(""),
  selectedAttachments: z.array(TenancyAttachmentSelectionSchema).default([]),
  contractSnapshot: ContractSnapshotSchema.nullable().default(null),
  signedContractDocumentId: id.nullable().default(null),
  status: z.enum(["draft", "final"]).default("draft"),
  listingReview: z.boolean().default(false),
});
export type Tenancy = z.infer<typeof TenancySchema>;

export const CostBillSchema = z.looseObject({
  id,
  propertyId: id,
  category: z.string().trim().min(1).max(80),
  amountCents: z.number().int().nonnegative(),
  periodStart: day,
  periodEnd: day,
  receiptDocumentId: id.nullable().default(null),
  heatingManualCents: cents.default(null),
});
export type CostBill = z.infer<typeof CostBillSchema>;

/** APF-26: Move-in and move-out handover protocols per tenancy. */
export const HANDOVER_KINDS = ["move_in", "move_out"] as const;
export type HandoverKind = (typeof HANDOVER_KINDS)[number];

export const HandoverRoomConditionSchema = z.looseObject({
  roomName: z.string().trim().min(1).max(200),
  scope: z.enum(["private", "shared"]).default("private"),
  condition: z.string().trim().max(500).default(""),
  cleanliness: z.string().trim().max(200).default(""),
  defects: z.string().trim().max(1000).default(""),
});
export type HandoverRoomCondition = z.infer<typeof HandoverRoomConditionSchema>;

export const HandoverMeterReadingSchema = z.looseObject({
  label: z.string().trim().min(1).max(120),
  meterNumber: z.string().trim().max(120).default(""),
  reading: z.string().trim().max(120).default(""),
  unit: z.string().trim().max(40).default(""),
});
export type HandoverMeterReading = z.infer<typeof HandoverMeterReadingSchema>;

export const HandoverKeyEntrySchema = z.looseObject({
  label: z.string().trim().min(1).max(120),
  count: z.number().int().min(0).max(99).default(1),
  notes: z.string().trim().max(300).default(""),
});
export type HandoverKeyEntry = z.infer<typeof HandoverKeyEntrySchema>;

export const HandoverInventoryEntrySchema = z.looseObject({
  name: z.string().trim().min(1).max(200),
  scope: z.enum(["unit", "shared"]).default("unit"),
  quantity: z.number().int().min(0).max(999).default(1),
  condition: z.string().trim().max(500).default(""),
  notes: z.string().trim().max(500).default(""),
});
export type HandoverInventoryEntry = z.infer<typeof HandoverInventoryEntrySchema>;

export const HandoverProtocolSchema = z.looseObject({
  id,
  tenancyId: id,
  unitId: id,
  kind: z.enum(HANDOVER_KINDS),
  date: day,
  time: z.string().trim().max(40).default(""),
  participants: z.string().trim().max(500).default(""),
  rooms: z.array(HandoverRoomConditionSchema).default([]),
  meters: z.array(HandoverMeterReadingSchema).default([]),
  keys: z.array(HandoverKeyEntrySchema).default([]),
  inventory: z.array(HandoverInventoryEntrySchema).default([]),
  photoDocumentIds: z.array(id).default([]),
  notes: z.string().trim().max(5000).default(""),
  /** Optional: only used on residential move-in for § 19 BMG when landlord is not the owner. */
  ownerNameIfDifferent: z.string().trim().max(200).default(""),
  /** Optional: additional moving-in resident names for § 19 BMG (one per line). */
  additionalResidents: z.string().trim().max(1000).default(""),
});
export type HandoverProtocol = z.infer<typeof HandoverProtocolSchema>;

export const LANDLORD_SCHEMA_VERSION = 9;
/** APF-17 wrote version 1, without unit files. APF-21 wrote version 2, without enquiries. APF-24 wrote version 5 with tenancies. */
const OLDEST_READABLE_VERSION = 1;

export const DOCUMENT_CATEGORIES = [
  "contract_attachment",
  "inventory",
  "contract",
  "nebenkosten",
  "photo",
  "certificate",
  "other",
] as const;

export const DocumentCategorySchema = z.enum(DOCUMENT_CATEGORIES);
export type DocumentCategory = z.infer<typeof DocumentCategorySchema>;

export const DOCUMENT_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
export const DocumentMimeTypeSchema = z.enum(DOCUMENT_MIME_TYPES);
export type DocumentMimeType = z.infer<typeof DocumentMimeTypeSchema>;

export const DocumentOwnerTypeSchema = z.enum(["property", "unit"]);
export type DocumentOwnerType = z.infer<typeof DocumentOwnerTypeSchema>;

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

export const DocumentRecordSchema = z
  .object({
    id: z.string().min(1),
    ownerType: DocumentOwnerTypeSchema,
    ownerId: z.string().min(1),
    name: z.string().trim().min(1).max(200),
    mimeType: DocumentMimeTypeSchema,
    sizeBytes: z.number().int().min(1).max(MAX_DOCUMENT_BYTES),
    category: DocumentCategorySchema,
    documentDate: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).default(""),
    expiryDate: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).default(""),
    isListingPhoto: z.boolean().default(false),
    photoOrder: z.number().int().min(0).default(0),
    isCover: z.boolean().default(false),
    createdAt: z.string().min(1),
  })
  .refine((d) => !(d.mimeType === "application/pdf" && (d.isListingPhoto || d.isCover)), {
    message: "Only images can be marked as listing photos",
  });

export type DocumentRecord = z.infer<typeof DocumentRecordSchema>;

export const LandlordDataSchema = z
  .looseObject({
    version: z.literal(LANDLORD_SCHEMA_VERSION),
    landlordProfile: LandlordProfileSchema.default(emptyLandlordProfile),
    properties: z.array(PropertySchema),
    documents: z.array(DocumentRecordSchema).default([]),
    enquiries: z.array(EnquirySchema).default([]),
    viewings: z.array(ViewingSchema).default([]),
    applications: z.array(UnitApplicationSchema).default([]),
    unitDrafts: z.array(UnitDraftSchema).default([]),
    tenancies: z.array(TenancySchema).default([]),
    costBills: z.array(CostBillSchema).default([]),
    propertyAttachments: z.array(PropertyAttachmentSchema).default([]),
    inventoryItems: z.array(InventoryItemSchema).default([]),
    handoverProtocols: z.array(HandoverProtocolSchema).default([]),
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
  return {
    version: LANDLORD_SCHEMA_VERSION,
    landlordProfile: emptyLandlordProfile(),
    properties: [],
    documents: [],
    enquiries: [],
    viewings: [],
    applications: [],
    unitDrafts: [],
    tenancies: [],
    costBills: [],
    propertyAttachments: [],
    inventoryItems: [],
    handoverProtocols: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Brings stored landlord data to the current version. Version 1 units (APF-17) get empty unit
 * file fields from the schema defaults. Unknown or damaged data throws, so the repository never
 * overwrites what it could not read.
 */
export function readLandlordData(stored: unknown): LandlordData {
  if (stored === undefined) return emptyLandlordData();
  if (
    isRecord(stored) &&
    typeof stored.version === "number" &&
    stored.version >= OLDEST_READABLE_VERSION &&
    stored.version < LANDLORD_SCHEMA_VERSION
  ) {
    return LandlordDataSchema.parse({ ...stored, version: LANDLORD_SCHEMA_VERSION });
  }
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

export type MoneyResult = { ok: true; cents: number | null } | { ok: false };

/**
 * Reads a money amount typed in German (1.234,56 or 650,5) or English (1,234.56 or 650.5) style
 * and returns integer cents. An empty input is "not entered" (null). With both separators, the
 * last one is the decimal separator. A single separator followed by exactly three digits and a
 * leading group of one to three digits is read as a thousands separator (1.250 is 1250).
 */
export function parseMoney(input: string): MoneyResult {
  let value = input.trim().replace(/\s|\u00a0/g, "");
  value = value.replace(/€$/, "").replace(/^€/, "");
  if (value === "") return { ok: true, cents: null };
  if (!/^\d[\d.,]*$/.test(value)) return { ok: false };

  const lastComma = value.lastIndexOf(",");
  const lastDot = value.lastIndexOf(".");
  let decimalSep: "," | "." | null = null;
  if (lastComma >= 0 && lastDot >= 0) {
    decimalSep = lastComma > lastDot ? "," : ".";
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? "," : ".";
    const parts = value.split(sep);
    const tail = parts[parts.length - 1] ?? "";
    const head = parts[0] ?? "";
    const thousands =
      parts.length > 2 || (tail.length === 3 && head.length >= 1 && head.length <= 3);
    decimalSep = thousands ? null : sep;
  }

  let whole = value;
  let fraction = "";
  if (decimalSep) {
    const at = value.lastIndexOf(decimalSep);
    whole = value.slice(0, at);
    fraction = value.slice(at + 1);
    if (!/^\d{1,2}$/.test(fraction) || whole.includes(decimalSep)) return { ok: false };
  }
  const groupSep = decimalSep === "," ? "." : decimalSep === "." ? "," : null;
  if (/[.,]/.test(whole)) {
    const seps = new Set(whole.match(/[.,]/g) ?? []);
    if (seps.size !== 1) return { ok: false };
    const used = [...seps][0];
    if (groupSep !== null && used !== groupSep) return { ok: false };
    if (!/^\d{1,3}(?:[.,]\d{3})+$/.test(whole)) return { ok: false };
    whole = whole.replace(/[.,]/g, "");
  }
  if (!/^\d+$/.test(whole)) return { ok: false };
  const centsValue = Number(whole) * 100 + Number(fraction.padEnd(2, "0") || "0");
  if (!Number.isSafeInteger(centsValue) || centsValue > 1_000_000_000) return { ok: false };
  return { ok: true, cents: centsValue };
}

/** Formats cents for an input field, with a comma in German and a point in English. */
export function formatMoneyInput(value: number | null, lang: "de" | "en"): string {
  if (value === null) return "";
  const text = (value / 100).toFixed(2);
  return lang === "de" ? text.replace(".", ",") : text;
}

/** Documents belonging strictly to this property or unit (no inheritance between apartments and rooms). */
export function documentsForOwner(
  data: Pick<LandlordData, "documents">,
  ownerType: DocumentOwnerType,
  ownerId: string,
): DocumentRecord[] {
  return data.documents.filter((d) => d.ownerType === ownerType && d.ownerId === ownerId);
}

/** Listing photos belonging strictly to this property or unit, ordered by photoOrder. Private files are excluded. */
export function listingPhotosForOwner(
  data: Pick<LandlordData, "documents">,
  ownerType: DocumentOwnerType,
  ownerId: string,
): DocumentRecord[] {
  return documentsForOwner(data, ownerType, ownerId)
    .filter((d) => d.isListingPhoto && d.mimeType !== "application/pdf")
    .sort((a, b) => a.photoOrder - b.photoOrder || a.createdAt.localeCompare(b.createdAt));
}
