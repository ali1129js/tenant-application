import templateData from "../data/contract-templates.json";
import { formatDay } from "../lib/dates";
import { monthlyTotalCents } from "./occupancy";
import type {
  ContractAttachmentSnapshot,
  ContractClause,
  ContractSnapshot,
  ContractTemplateId,
  InventoryItem,
  LandlordData,
  Property,
  Tenancy,
  TenancyAttachmentSelection,
  Unit,
} from "./schema";

export const CONTRACT_TEMPLATE_VERSION = templateData.templateVersion;
export const BUNDESLAENDER: readonly string[] = templateData.bundeslaender;
export const CONTRACT_DISCLAIMER = templateData.disclaimer;
export const CONTRACT_LANGUAGE_NOTICE = templateData.languageNotice;

export type ContractMissingField =
  | "landlordName"
  | "landlordAddress"
  | "propertyAddress"
  | "tenantName"
  | "startDate"
  | "rent"
  | "deposit";

export function defaultTemplateForUnit(unit: Pick<Unit, "type" | "use">): ContractTemplateId {
  if (unit.use === "non-residential") return "storage";
  if (unit.type === "room") return "room";
  if (unit.type === "parking") return "storage";
  return "apartment";
}

export function resolveTemplateId(tenancy: Tenancy, unit: Unit): ContractTemplateId {
  return tenancy.contractTemplate ?? defaultTemplateForUnit(unit);
}

export function findPropertyAndUnit(
  data: LandlordData,
  unitId: string,
): { property: Property; unit: Unit } | null {
  for (const property of data.properties) {
    const unit = property.units.find((u) => u.id === unitId);
    if (unit) return { property, unit };
  }
  return null;
}

function formatCents(cents: number | null, lang: "de" | "en"): string {
  if (cents === null) return lang === "de" ? "nicht angegeben" : "not specified";
  const value = (cents / 100).toFixed(2);
  return lang === "de" ? `${value.replace(".", ",")} EUR` : `EUR ${value}`;
}

function formatArea(area: number, lang: "de" | "en"): string {
  const num = Number.isInteger(area) ? String(area) : area.toFixed(1);
  return lang === "de" ? `${num.replace(".", ",")} m²` : `${num} m²`;
}

function nebenkostenLabel(kind: Unit["nebenkostenKind"], lang: "de" | "en"): string {
  if (kind === "flat") return lang === "de" ? "Pauschale" : "flat rate";
  if (kind === "included") return lang === "de" ? "inklusive" : "included";
  return lang === "de"
    ? "Vorauszahlung (mit Abrechnung)"
    : "advance payment (with annual statement)";
}

/** Lists required fields that must be filled before a contract may be printed. */
export function validateContractInput(
  data: LandlordData,
  tenancy: Tenancy,
): ContractMissingField[] {
  const missing: ContractMissingField[] = [];
  const profile = data.landlordProfile;
  if (!profile.name.trim()) missing.push("landlordName");
  if (
    !profile.street.trim() ||
    !profile.houseNumber.trim() ||
    !profile.postalCode.trim() ||
    !profile.city.trim()
  ) {
    missing.push("landlordAddress");
  }
  const located = findPropertyAndUnit(data, tenancy.unitId);
  if (
    !located ||
    !located.property.street.trim() ||
    !located.property.houseNumber.trim() ||
    !located.property.postalCode.trim() ||
    !located.property.city.trim()
  ) {
    missing.push("propertyAddress");
  }
  if (!tenancy.tenantName.trim()) missing.push("tenantName");
  if (!tenancy.startDate.trim()) missing.push("startDate");
  if (tenancy.rentCents === null) missing.push("rent");
  if (
    tenancy.depositKind === "agreed" ||
    (tenancy.depositKind === "fixed" && tenancy.depositCents === null)
  ) {
    missing.push("deposit");
  }
  return missing;
}

type ContractSnapshotBase = Pick<
  ContractSnapshot,
  | "snapshotVersion"
  | "templateId"
  | "templateVersion"
  | "generatedAt"
  | "retroactive"
  | "bundesland"
  | "landlord"
  | "property"
  | "unit"
  | "tenancy"
>;

function buildClauses(lang: "de" | "en", snapshot: ContractSnapshotBase): ContractClause[] {
  const tpl = templateData.templates[snapshot.templateId];
  const de = lang === "de";
  const clauses: ContractClause[] = [];

  // § 1 Parties
  const landlordAddress =
    `${snapshot.landlord.street} ${snapshot.landlord.houseNumber}, ${snapshot.landlord.postalCode} ${snapshot.landlord.city}`.trim();
  const landlordContact = [
    snapshot.landlord.email ? `E-Mail: ${snapshot.landlord.email}` : "",
    snapshot.landlord.phone ? `${de ? "Telefon" : "Phone"}: ${snapshot.landlord.phone}` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const tenantContact = [
    snapshot.tenancy.tenantAddress,
    snapshot.tenancy.tenantEmail ? `E-Mail: ${snapshot.tenancy.tenantEmail}` : "",
    snapshot.tenancy.tenantPhone
      ? `${de ? "Telefon" : "Phone"}: ${snapshot.tenancy.tenantPhone}`
      : "",
  ]
    .filter(Boolean)
    .join(", ");

  clauses.push({
    heading: de ? "§ 1 Vertragsparteien" : "Section 1: Contracting Parties",
    body: [
      tpl.intro[lang],
      `${de ? "Vermieter" : "Landlord"}: ${snapshot.landlord.name || (de ? "(offen)" : "(missing)")}, ${landlordAddress}${landlordContact ? ` (${landlordContact})` : ""}`,
      `${de ? "Mieter" : "Tenant"}: ${snapshot.tenancy.tenantName}${tenantContact ? ` (${tenantContact})` : ""}`,
    ].join("\n"),
  });

  // § 2 Rental Object
  const propAddress =
    `${snapshot.property.street} ${snapshot.property.houseNumber}, ${snapshot.property.postalCode} ${snapshot.property.city}`.trim();
  const objectLines: string[] = [
    `${tpl.objectLabel[lang]}: ${snapshot.unit.name} (${snapshot.property.name}, ${propAddress})`,
    `${de ? "Lage / Etage" : "Floor"}: ${snapshot.unit.floor || (de ? "nicht angegeben" : "not specified")}, ${de ? "Fläche" : "Area"}: ${formatArea(snapshot.unit.area, lang)}`,
  ];
  if (snapshot.templateId === "apartment" && snapshot.unit.roomNames.length > 0) {
    objectLines.push(
      `${de ? "Zugehörige Räume" : "Included rooms"}: ${snapshot.unit.roomNames.join(", ")}`,
    );
  }
  if (snapshot.templateId === "room") {
    objectLines.push(
      `${de ? "Privates Zimmer" : "Private room"}: ${snapshot.unit.name}${snapshot.unit.parentApartmentName ? ` (${de ? "in Wohnung" : "in apartment"} ${snapshot.unit.parentApartmentName})` : ""}`,
    );
    if (snapshot.unit.furnishing) {
      objectLines.push(`${de ? "Möblierung" : "Furnishing"}: ${snapshot.unit.furnishing}`);
    }
    objectLines.push(
      `${de ? "Gemeinschaftsflächen und Mitbenutzung" : "Shared facilities"}: ${snapshot.unit.sharedFacilities || (de ? "keine gesondert angegeben" : "none specified")}`,
    );
  } else if (snapshot.unit.furnishing) {
    objectLines.push(`${de ? "Ausstattung" : "Furnishing"}: ${snapshot.unit.furnishing}`);
  }
  if (snapshot.tenancy.parkingIncluded) {
    objectLines.push(
      de
        ? "Ein Stellplatz ist im Mietverhältnis enthalten."
        : "A parking space is included in this tenancy.",
    );
  }
  clauses.push({
    heading: de ? "§ 2 Mietgegenstand" : "Section 2: Rental Object",
    body: objectLines.join("\n"),
  });

  // § 3 Rental Period
  const startLabel = formatDay(snapshot.tenancy.startDate, lang);
  const periodLines: string[] = [
    snapshot.tenancy.endDate
      ? de
        ? `Das Mietverhältnis beginnt am ${startLabel} und endet befristet am ${formatDay(snapshot.tenancy.endDate, lang)}.`
        : `The tenancy begins on ${startLabel} and ends on ${formatDay(snapshot.tenancy.endDate, lang)}.`
      : de
        ? `Das Mietverhältnis beginnt am ${startLabel} und läuft auf unbestimmte Zeit.`
        : `The tenancy begins on ${startLabel} and runs for an indefinite period.`,
  ];
  if (snapshot.tenancy.handoverTime) {
    periodLines.push(`${de ? "Übergabezeit" : "Handover time"}: ${snapshot.tenancy.handoverTime}`);
  }
  if (snapshot.tenancy.returnTime) {
    periodLines.push(`${de ? "Rückgabezeit" : "Return time"}: ${snapshot.tenancy.returnTime}`);
  }
  periodLines.push(tpl.terminationClause[lang]);
  clauses.push({
    heading: de ? "§ 3 Mietzeit und Kündigung" : "Section 3: Rental Period and Termination",
    body: periodLines.join("\n"),
  });

  // § 4 Rent & Nebenkosten
  const total = monthlyTotalCents(snapshot.tenancy.rentCents, snapshot.tenancy.nebenkostenCents);
  const rentLines: string[] = [
    `${de ? "Kaltmiete (monatlich)" : "Base rent (monthly)"}: ${formatCents(snapshot.tenancy.rentCents, lang)}`,
    `${de ? "Nebenkosten" : "Nebenkosten"} (${nebenkostenLabel(snapshot.tenancy.nebenkostenKind, lang)}): ${formatCents(snapshot.tenancy.nebenkostenCents, lang)}`,
    `${de ? "Gesamtmiete (monatlich)" : "Monthly total"}: ${formatCents(total, lang)}`,
    de
      ? `Die Miete ist monatlich im Voraus bis zum ${snapshot.tenancy.paymentDueDay}. Werktag eines jeden Monats fällig.`
      : `Rent is due monthly in advance by business day ${snapshot.tenancy.paymentDueDay} of each month.`,
  ];
  if (snapshot.tenancy.includedNebenkosten) {
    rentLines.push(
      `${de ? "Enthaltene Betriebskosten" : "Included operating costs"}: ${snapshot.tenancy.includedNebenkosten}`,
    );
  }
  if (snapshot.landlord.iban) {
    const bankParts = [
      `IBAN: ${snapshot.landlord.iban}`,
      snapshot.landlord.bic ? `BIC: ${snapshot.landlord.bic}` : "",
      snapshot.landlord.bankName ? snapshot.landlord.bankName : "",
    ].filter(Boolean);
    rentLines.push(`${de ? "Bankverbindung" : "Bank details"}: ${bankParts.join(", ")}`);
  }
  clauses.push({
    heading: de ? "§ 4 Miete und Nebenkosten" : "Section 4: Rent and Operating Costs",
    body: rentLines.join("\n"),
  });

  // § 5 Deposit (one consistent amount)
  const depositText =
    snapshot.tenancy.depositKind === "none"
      ? de
        ? "Es wird keine Kaution vereinbart."
        : "No security deposit is agreed."
      : snapshot.tenancy.depositKind === "fixed"
        ? de
          ? `Der Mieter leistet eine Kaution in Höhe von ${formatCents(snapshot.tenancy.depositCents, lang)} gemäß § 551 BGB (höchstens drei Nettokaltmieten, Zahlung in bis zu drei gleichen monatlichen Raten möglich).`
          : `The tenant pays a security deposit of ${formatCents(snapshot.tenancy.depositCents, lang)} in accordance with Section 551 BGB (at most three months of base rent, payable in up to three equal monthly instalments).`
        : de
          ? "Die Kaution ist vor Vertragsabschluss noch festzulegen."
          : "The security deposit must still be resolved before signing.";
  clauses.push({
    heading: de ? "§ 5 Kaution" : "Section 5: Security Deposit",
    body: depositText,
  });

  // § 6 Use & Occupants
  const useLines = [tpl.useClause[lang]];
  if (snapshot.templateId !== "storage") {
    useLines.push(
      de
        ? `Zulässige Personenzahl: ${snapshot.tenancy.occupants}.`
        : `Permitted number of occupants: ${snapshot.tenancy.occupants}.`,
    );
  }
  clauses.push({
    heading: de ? "§ 6 Nutzung und Belegung" : "Section 6: Use and Occupancy",
    body: useLines.join("\n"),
  });

  // § 7 Initial Condition
  clauses.push({
    heading: de ? "§ 7 Zustand bei Übergabe" : "Section 7: Initial Condition",
    body:
      snapshot.tenancy.initialCondition ||
      (de
        ? "Der Zustand des Mietgegenstands wird bei Übergabe in einem gesonderten Übergabeprotokoll festgehalten."
        : "The condition of the rental object is recorded in a separate handover protocol upon move-in."),
  });

  // § 8 House Rules
  clauses.push({
    heading: de ? "§ 8 Hausordnung" : "Section 8: House Rules",
    body:
      snapshot.property.houseRules ||
      (de
        ? "Der Mieter verpflichtet sich zur Einhaltung der allgemeinen Ruhezeiten sowie zum pfleglichen Umgang mit Gemeinschaftsflächen."
        : "The tenant agrees to observe general quiet hours and treat shared areas with care."),
  });

  // § 9 Individual Agreements
  clauses.push({
    heading: de ? "§ 9 Individuelle Vereinbarungen" : "Section 9: Individual Agreements",
    body:
      snapshot.tenancy.individualAgreements ||
      (de ? "Keine weiteren individuellen Vereinbarungen." : "No further individual agreements."),
  });

  // § 10 Final Provisions & Bundesland
  const finalLines = [tpl.severabilityClause[lang]];
  if (snapshot.bundesland) {
    finalLines.push(
      de
        ? `Ausgewähltes Bundesland: ${snapshot.bundesland}. Etwaige landesrechtliche Vorgaben (z. B. Mietpreisbremse, Zweckentfremdungsverbot oder kommunale Satzungen) sind gesondert zu prüfen.`
        : `Selected federal state (Bundesland): ${snapshot.bundesland}. Any state-specific rules (such as rent caps or local housing regulations) should be checked separately.`,
    );
  } else {
    finalLines.push(
      de
        ? "Kein Bundesland ausgewählt. Etwaige landesrechtliche Vorgaben sind gesondert zu prüfen."
        : "No federal state selected. Any state-specific rules should be checked separately.",
    );
  }
  clauses.push({
    heading: de ? "§ 10 Schlussbestimmungen" : "Section 10: Final Provisions",
    body: finalLines.join("\n"),
  });

  return clauses;
}

/** Builds a self-contained contract snapshot from the current landlord data and tenancy. */
export function buildContractSnapshot(
  data: LandlordData,
  tenancy: Tenancy,
  options: { now?: Date; retroactive?: boolean } = {},
): ContractSnapshot {
  const located = findPropertyAndUnit(data, tenancy.unitId);
  if (!located) throw new Error("Unknown unit for contract");
  const { property, unit } = located;
  const templateId = resolveTemplateId(tenancy, unit);
  const childRooms = property.units
    .filter((u) => u.parentId === unit.id && !u.archived)
    .map((u) => u.name);
  const parentApartment = unit.parentId
    ? (property.units.find((u) => u.id === unit.parentId) ?? null)
    : null;
  const sharedFacilities =
    unit.sharedFacilities.trim() || parentApartment?.sharedFacilities.trim() || "";
  const bundesland = property.bundesland.trim() || data.landlordProfile.bundesland.trim();

  const base: ContractSnapshotBase = {
    snapshotVersion: 1,
    templateId,
    templateVersion: CONTRACT_TEMPLATE_VERSION,
    generatedAt: (options.now ?? new Date()).toISOString(),
    retroactive: options.retroactive ?? false,
    bundesland,
    landlord: { ...data.landlordProfile },
    property: {
      name: property.name,
      street: property.street,
      houseNumber: property.houseNumber,
      postalCode: property.postalCode,
      city: property.city,
      houseRules: property.houseRules,
    },
    unit: {
      id: unit.id,
      name: unit.name,
      type: unit.type,
      use: unit.use,
      floor: unit.floor,
      area: unit.area,
      furnishing: unit.furnishing,
      sharedFacilities,
      roomNames: childRooms,
      parentApartmentName: parentApartment?.name ?? null,
    },
    tenancy: {
      id: tenancy.id,
      tenantName: tenancy.tenantName,
      tenantAddress: tenancy.tenantAddress,
      tenantEmail: tenancy.tenantEmail,
      tenantPhone: tenancy.tenantPhone,
      startDate: tenancy.startDate,
      endDate: tenancy.endDate,
      rentCents: tenancy.rentCents,
      nebenkostenKind: unit.nebenkostenKind,
      nebenkostenCents: tenancy.nebenkostenCents,
      depositKind: tenancy.depositKind,
      depositCents: tenancy.depositCents,
      occupants: tenancy.occupants,
      initialCondition: tenancy.initialCondition,
      handoverTime: tenancy.handoverTime,
      returnTime: tenancy.returnTime,
      paymentDueDay: tenancy.paymentDueDay,
      includedNebenkosten: tenancy.includedNebenkosten,
      parkingIncluded: tenancy.parkingIncluded,
      individualAgreements: tenancy.individualAgreements,
    },
  };

  return {
    ...base,
    clausesDe: buildClauses("de", base),
    clausesEn: buildClauses("en", base),
    attachments: buildAttachmentSnapshots(data, property, unit, tenancy),
  };
}
export interface MissingAttachmentWarning {
  selection: TenancyAttachmentSelection;
  reason: "deleted" | "empty_text" | "missing_file" | "empty_inventory";
  title: string;
}

/** Inventory items relevant for a unit: private items of that unit (or its child rooms for an apartment) and shared items of the property/parent apartment. */
export function inventoryForUnit(
  data: LandlordData,
  property: Property,
  unit: Unit,
): { privateItems: InventoryItem[]; sharedItems: InventoryItem[] } {
  const childIds = new Set(property.units.filter((u) => u.parentId === unit.id).map((u) => u.id));
  const relevantPrivateIds = new Set([unit.id, ...childIds]);
  const propItems = data.inventoryItems.filter((item) => item.propertyId === property.id);
  const privateItems = propItems.filter(
    (item) => item.scope === "unit" && item.unitId !== null && relevantPrivateIds.has(item.unitId),
  );
  const sharedItems = propItems.filter(
    (item) =>
      item.scope === "shared" &&
      (item.unitId === null || item.unitId === unit.id || item.unitId === unit.parentId),
  );
  return { privateItems, sharedItems };
}

/** Generates the Nebenkosten & deposit attachment directly from the contract fields so values cannot differ. */
export function buildNebenkostenAttachmentBody(
  lang: "de" | "en",
  unit: Pick<Unit, "nebenkostenKind">,
  tenancy: Pick<
    Tenancy,
    | "rentCents"
    | "nebenkostenCents"
    | "depositKind"
    | "depositCents"
    | "paymentDueDay"
    | "includedNebenkosten"
  >,
): string {
  const de = lang === "de";
  const total = monthlyTotalCents(tenancy.rentCents, tenancy.nebenkostenCents);
  const depositLine =
    tenancy.depositKind === "none"
      ? de
        ? "Kaution: Keine Kaution vereinbart"
        : "Security deposit: None"
      : tenancy.depositKind === "fixed"
        ? `${de ? "Kaution" : "Security deposit"}: ${formatCents(tenancy.depositCents, lang)}`
        : de
          ? "Kaution: Noch zu vereinbaren"
          : "Security deposit: To be agreed";
  const lines = [
    `${de ? "Kaltmiete (monatlich)" : "Base rent (monthly)"}: ${formatCents(tenancy.rentCents, lang)}`,
    `${de ? "Nebenkosten" : "Nebenkosten"} (${nebenkostenLabel(unit.nebenkostenKind, lang)}): ${formatCents(tenancy.nebenkostenCents, lang)}`,
    `${de ? "Monatliche Gesamtmiete" : "Monthly total"}: ${formatCents(total, lang)}`,
    depositLine,
    de
      ? `Fälligkeit: bis zum ${tenancy.paymentDueDay}. Werktag monatlich im Voraus`
      : `Payment due: business day ${tenancy.paymentDueDay} monthly in advance`,
  ];
  if (tenancy.includedNebenkosten.trim()) {
    lines.push(
      `${de ? "Enthaltene Betriebskosten" : "Included operating costs"}: ${tenancy.includedNebenkosten.trim()}`,
    );
  }
  return lines.join("\n");
}

function formatInventoryBody(
  lang: "de" | "en",
  privateItems: InventoryItem[],
  sharedItems: InventoryItem[],
): string {
  const de = lang === "de";
  const lines: string[] = [];
  const fmt = (item: InventoryItem) =>
    `- ${item.quantity}x ${item.name}${item.condition ? ` (${item.condition})` : ""}`;
  if (privateItems.length > 0) {
    lines.push(de ? "Privater Bereich / Einheit:" : "Private room / unit:");
    privateItems.forEach((item) => lines.push(fmt(item)));
  }
  if (sharedItems.length > 0) {
    lines.push(de ? "Gemeinschaftsflächen:" : "Shared areas:");
    sharedItems.forEach((item) => lines.push(fmt(item)));
  }
  if (lines.length === 0) {
    lines.push(de ? "Kein Inventar hinterlegt." : "No inventory items recorded.");
  }
  return lines.join("\n");
}

/** Warns about any selected contract attachments that are missing or empty before finalising. */
export function findMissingAttachments(
  data: LandlordData,
  tenancy: Tenancy,
): MissingAttachmentWarning[] {
  const warnings: MissingAttachmentWarning[] = [];
  const located = findPropertyAndUnit(data, tenancy.unitId);
  for (const sel of tenancy.selectedAttachments) {
    if (sel.kind === "property") {
      const att = data.propertyAttachments.find((a) => a.id === sel.attachmentId);
      if (!att) {
        warnings.push({ selection: sel, reason: "deleted", title: sel.attachmentId });
      } else if (att.source === "text" && !att.bodyText.trim()) {
        warnings.push({ selection: sel, reason: "empty_text", title: att.title });
      } else if (
        att.source === "file" &&
        (!att.documentId || !data.documents.some((d) => d.id === att.documentId))
      ) {
        warnings.push({ selection: sel, reason: "missing_file", title: att.title });
      }
    } else if (sel.kind === "generated_inventory" && located) {
      const { privateItems, sharedItems } = inventoryForUnit(data, located.property, located.unit);
      if (privateItems.length === 0 && sharedItems.length === 0) {
        warnings.push({ selection: sel, reason: "empty_inventory", title: "Inventory" });
      }
    }
  }
  return warnings;
}

export function buildAttachmentSnapshots(
  data: LandlordData,
  property: Property,
  unit: Unit,
  tenancy: Tenancy,
): ContractAttachmentSnapshot[] {
  const snapshots: ContractAttachmentSnapshot[] = [];
  let num = 1;
  for (const sel of tenancy.selectedAttachments) {
    if (sel.kind === "property") {
      const att = data.propertyAttachments.find((a) => a.id === sel.attachmentId);
      if (!att) continue;
      const doc = att.documentId
        ? (data.documents.find((d) => d.id === att.documentId) ?? null)
        : null;
      snapshots.push({
        number: num++,
        kind: "property",
        type: att.type,
        titleDe: att.title,
        titleEn: att.title,
        source: att.source,
        bodyDe: att.source === "text" ? att.bodyText : "",
        bodyEn: att.source === "text" ? att.bodyText : "",
        fileName: doc?.name ?? "",
        documentId: doc?.id ?? null,
      });
    } else if (sel.kind === "generated_nebenkosten") {
      snapshots.push({
        number: num++,
        kind: "generated_nebenkosten",
        type: "nebenkosten",
        titleDe: "Nebenkosten- und Kautionsübersicht",
        titleEn: "Nebenkosten and Security Deposit Summary",
        source: "generated",
        bodyDe: buildNebenkostenAttachmentBody("de", unit, tenancy),
        bodyEn: buildNebenkostenAttachmentBody("en", unit, tenancy),
        fileName: "",
        documentId: null,
      });
    } else if (sel.kind === "generated_inventory") {
      const { privateItems, sharedItems } = inventoryForUnit(data, property, unit);
      snapshots.push({
        number: num++,
        kind: "generated_inventory",
        type: "inventory",
        titleDe: "Inventarliste",
        titleEn: "Inventory List",
        source: "generated",
        bodyDe: formatInventoryBody("de", privateItems, sharedItems),
        bodyEn: formatInventoryBody("en", privateItems, sharedItems),
        fileName: "",
        documentId: null,
      });
    }
  }
  return snapshots;
}
