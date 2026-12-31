import { inventoryForUnit } from "./contract";
import {
  newId,
  type HandoverInventoryEntry,
  type HandoverKeyEntry,
  type HandoverKind,
  type HandoverMeterReading,
  type HandoverProtocol,
  type HandoverRoomCondition,
  type LandlordData,
  type Property,
  type Tenancy,
  type Unit,
} from "./schema";

function defaultRoomsForUnit(
  property: Property,
  unit: Unit,
  lang: "de" | "en",
): HandoverRoomCondition[] {
  const de = lang === "de";
  if (unit.type === "apartment") {
    const childRooms = property.units.filter((u) => u.parentId === unit.id && !u.archived);
    if (childRooms.length > 0) {
      return childRooms.map((room) => ({
        roomName: room.name,
        scope: "private",
        condition: "",
        cleanliness: "",
        defects: "",
      }));
    }
    return [
      {
        roomName: unit.name,
        scope: "private",
        condition: "",
        cleanliness: "",
        defects: "",
      },
    ];
  }
  if (unit.type === "room") {
    const parent = unit.parentId ? property.units.find((u) => u.id === unit.parentId) : undefined;
    const sharedDesc =
      unit.sharedFacilities.trim() ||
      parent?.sharedFacilities.trim() ||
      (de
        ? "Gemeinschaftsflächen (Küche, Bad, Flur)"
        : "Shared facilities (kitchen, bath, hallway)");
    return [
      {
        roomName: unit.name,
        scope: "private",
        condition: "",
        cleanliness: "",
        defects: "",
      },
      {
        roomName: sharedDesc,
        scope: "shared",
        condition: "",
        cleanliness: "",
        defects: "",
      },
    ];
  }
  return [
    {
      roomName: unit.name,
      scope: "private",
      condition: "",
      cleanliness: "",
      defects: "",
    },
  ];
}

function defaultMeters(lang: "de" | "en"): HandoverMeterReading[] {
  const de = lang === "de";
  return [
    { label: de ? "Strom" : "Electricity", meterNumber: "", reading: "", unit: "kWh" },
    { label: de ? "Heizung" : "Heating", meterNumber: "", reading: "", unit: "" },
    { label: de ? "Kaltwasser" : "Cold water", meterNumber: "", reading: "", unit: "m³" },
    { label: de ? "Warmwasser" : "Hot water", meterNumber: "", reading: "", unit: "m³" },
  ];
}

function defaultKeys(unit: Unit, lang: "de" | "en"): HandoverKeyEntry[] {
  const de = lang === "de";
  if (unit.use === "non-residential") {
    return [{ label: de ? "Zugangsschlüssel" : "Access key", count: 1, notes: "" }];
  }
  return [
    { label: de ? "Haustür" : "Building entrance", count: 1, notes: "" },
    {
      label:
        unit.type === "room"
          ? de
            ? "Zimmerschlüssel"
            : "Room key"
          : de
            ? "Wohnungstür"
            : "Apartment door",
      count: 1,
      notes: "",
    },
    { label: de ? "Briefkasten" : "Mailbox", count: 1, notes: "" },
  ];
}

/** Creates a blank move-in or move-out protocol prefilled from APF-27 inventory or the move-in protocol. */
export function buildInitialProtocol(
  data: LandlordData,
  property: Property,
  unit: Unit,
  tenancy: Tenancy,
  kind: HandoverKind,
  lang: "de" | "en",
): HandoverProtocol {
  const moveIn =
    kind === "move_out"
      ? (data.handoverProtocols.find((p) => p.tenancyId === tenancy.id && p.kind === "move_in") ??
        null)
      : null;

  const { privateItems, sharedItems } = inventoryForUnit(data, property, unit);
  const defaultInventory: HandoverInventoryEntry[] = [...privateItems, ...sharedItems].map(
    (item) => ({
      name: item.name,
      scope: item.scope,
      quantity: item.quantity,
      condition: item.condition,
      notes: "",
    }),
  );

  const landlordName = data.landlordProfile.name.trim();
  const participants = [landlordName, tenancy.tenantName].filter(Boolean).join(", ");

  if (kind === "move_out" && moveIn) {
    return {
      id: newId(),
      tenancyId: tenancy.id,
      unitId: unit.id,
      kind: "move_out",
      date: tenancy.endDate || new Date().toISOString().slice(0, 10),
      time: tenancy.returnTime || "",
      participants: moveIn.participants || participants,
      rooms: moveIn.rooms.map((r) => ({
        roomName: r.roomName,
        scope: r.scope,
        condition: "",
        cleanliness: "",
        defects: "",
      })),
      meters: moveIn.meters.map((m) => ({
        label: m.label,
        meterNumber: m.meterNumber,
        reading: "",
        unit: m.unit,
      })),
      keys: moveIn.keys.map((k) => ({
        label: k.label,
        count: k.count,
        notes: "",
      })),
      inventory: moveIn.inventory.map((i) => ({
        name: i.name,
        scope: i.scope,
        quantity: i.quantity,
        condition: "",
        notes: "",
      })),
      photoDocumentIds: [],
      notes: "",
      ownerNameIfDifferent: "",
      additionalResidents: "",
    };
  }

  return {
    id: newId(),
    tenancyId: tenancy.id,
    unitId: unit.id,
    kind,
    date:
      kind === "move_in"
        ? tenancy.startDate
        : tenancy.endDate || new Date().toISOString().slice(0, 10),
    time: kind === "move_in" ? tenancy.handoverTime || "" : tenancy.returnTime || "",
    participants,
    rooms: defaultRoomsForUnit(property, unit, lang),
    meters: defaultMeters(lang),
    keys: defaultKeys(unit, lang),
    inventory: defaultInventory,
    photoDocumentIds: [],
    notes: "",
    ownerNameIfDifferent: "",
    additionalResidents: "",
  };
}

/** § 19 BMG Wohnungsgeberbestätigung fields (only for residential tenancies, never storage). */
export interface WohnungsgeberConfirmation {
  landlordName: string;
  landlordAddress: string;
  ownerNameIfDifferent: string;
  eventType: "Einzug";
  moveInDate: string;
  dwellingAddress: string;
  residents: string[];
}

export function canIssueWohnungsgeberConfirmation(unit: Pick<Unit, "use">): boolean {
  return unit.use === "residential";
}

export function buildWohnungsgeberConfirmation(
  data: LandlordData,
  property: Property,
  unit: Unit,
  tenancy: Tenancy,
  moveInProtocol: HandoverProtocol,
): WohnungsgeberConfirmation | null {
  if (!canIssueWohnungsgeberConfirmation(unit)) return null;
  const p = data.landlordProfile;
  const landlordAddress = [
    [p.street, p.houseNumber].filter(Boolean).join(" "),
    [p.postalCode, p.city].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(", ");
  const dwellingAddress = [
    `${property.street} ${property.houseNumber}`.trim(),
    `${property.postalCode} ${property.city}`.trim(),
    unit.name,
    unit.floor ? `(${unit.floor})` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const extras = moveInProtocol.additionalResidents
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const residents = [tenancy.tenantName, ...extras];
  return {
    landlordName: p.name,
    landlordAddress,
    ownerNameIfDifferent: moveInProtocol.ownerNameIfDifferent.trim(),
    eventType: "Einzug",
    moveInDate: moveInProtocol.date || tenancy.startDate,
    dwellingAddress,
    residents,
  };
}
