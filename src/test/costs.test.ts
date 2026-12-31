import { describe, expect, it } from "vitest";
import {
  buildDraftStatement,
  categoryIsChargeable,
  splitCents,
  statementForTenant,
} from "../landlord/costs";
import {
  emptyLandlordData,
  LANDLORD_SCHEMA_VERSION,
  readLandlordData,
  type LandlordData,
  type Tenancy,
  type Unit,
} from "../landlord/schema";

function unit(over: Partial<Unit> & Pick<Unit, "id" | "name" | "type" | "area">): Unit {
  return {
    use: "residential",
    floor: "1",
    ownerOccupied: false,
    parentId: null,
    code: "",
    kaltmieteCents: null,
    nebenkostenKind: "advance",
    nebenkostenCents: 10000,
    depositCents: null,
    availableFrom: "",
    furnishing: "",
    sharedFacilities: "",
    privateNotes: "",
    advertisingMode: "whole",
    archived: false,
    listingPostings: [],
    listingChangedAt: "",
    ...over,
  };
}

function tenancy(over: Partial<Tenancy> & Pick<Tenancy, "id" | "unitId" | "tenantName">): Tenancy {
  return {
    applicationId: null,
    tenantAddress: "",
    tenantEmail: "",
    tenantPhone: "",
    startDate: "2026-01-01",
    endDate: "",
    rentCents: 80000,
    nebenkostenCents: 10000,
    depositKind: "fixed",
    depositCents: null,
    occupants: 1,
    initialCondition: "",
    handoverTime: "",
    returnTime: "",
    paymentDueDay: 3,
    includedNebenkosten: "",
    parkingIncluded: false,
    individualAgreements: "",
    selectedAttachments: [],
    contractSnapshot: null,
    signedContractDocumentId: null,
    status: "final",
    listingReview: false,
    ...over,
  };
}

function base(): LandlordData {
  const data = emptyLandlordData();
  data.properties = [
    {
      id: "p1",
      name: "Demo Wohnen GmbH house",
      street: "Beispielstraße",
      houseNumber: "1",
      postalCode: "10115",
      city: "Berlin",
      bundesland: "",
      houseRules: "",
      energy: {
        type: "",
        finalEnergyValue: null,
        heatingSource: "",
        yearBuilt: null,
        efficiencyClass: "",
        expiryDate: "",
      },
      units: [
        unit({ id: "apt", name: "Garden apartment", type: "apartment", area: 80 }),
        unit({ id: "room-a", name: "Room A", type: "room", area: 20, parentId: "apt" }),
        unit({ id: "room-b", name: "Room B", type: "room", area: 20, parentId: "apt" }),
        unit({
          id: "owner",
          name: "Owner floor",
          type: "apartment",
          area: 20,
          parentId: null,
          ownerOccupied: true,
        }),
      ],
    },
  ];
  data.costBills = [
    {
      id: "b1",
      propertyId: "p1",
      category: "water",
      amountCents: 10000,
      periodStart: "2026-01-01",
      periodEnd: "2026-12-31",
      receiptDocumentId: null,
      heatingManualCents: null,
    },
  ];
  return data;
}

describe("APF-25 costs", () => {
  it("keeps the owner share and counts an apartment once", () => {
    const data = base();
    data.tenancies = [tenancy({ id: "t1", unitId: "apt", tenantName: "Sam Sample" })];
    const statement = buildDraftStatement(data, data.properties[0]!, "2026-01-01", "2026-12-31");
    const tenant = statement.lines.find((line) => line.tenancyId === "t1");
    const owner = statement.lines.find((line) => line.owner);
    expect(tenant?.shareCents).toBe(8000);
    expect(owner?.shareCents).toBe(2000);
    expect(statement.lines.filter((line) => line.unitId === "apt" && !line.owner)).toHaveLength(1);
  });

  it("splits a room rental including shared area", () => {
    const data = base();
    data.tenancies = [
      tenancy({ id: "ra", unitId: "room-a", tenantName: "Room A tenant" }),
      tenancy({ id: "rb", unitId: "room-b", tenantName: "Room B tenant" }),
    ];
    const statement = buildDraftStatement(data, data.properties[0]!, "2026-01-01", "2026-12-31");
    const a = statement.lines.find((line) => line.tenancyId === "ra")?.shareCents ?? 0;
    const b = statement.lines.find((line) => line.tenancyId === "rb")?.shareCents ?? 0;
    expect(a + b).toBe(8000);
    expect(Math.abs(a - b)).toBeLessThanOrEqual(31);
  });

  it("uses the tenancies active when whole and room rentals switch", () => {
    const data = base();
    data.tenancies = [
      tenancy({
        id: "whole",
        unitId: "apt",
        tenantName: "Whole tenant",
        startDate: "2026-01-01",
        endDate: "2026-06-30",
      }),
      tenancy({ id: "ra", unitId: "room-a", tenantName: "Room A tenant", startDate: "2026-07-01" }),
      tenancy({ id: "rb", unitId: "room-b", tenantName: "Room B tenant", startDate: "2026-07-01" }),
    ];
    const statement = buildDraftStatement(data, data.properties[0]!, "2026-01-01", "2026-12-31");
    expect(statement.lines.some((line) => line.tenancyId === "whole")).toBe(true);
    expect(statement.lines.some((line) => line.tenancyId === "ra")).toBe(true);
  });

  it("prorates a partial tenancy and leaves vacancy with the owner", () => {
    const data = base();
    data.tenancies = [
      tenancy({ id: "part", unitId: "apt", tenantName: "Partial", startDate: "2026-07-01" }),
    ];
    const statement = buildDraftStatement(data, data.properties[0]!, "2026-01-01", "2026-12-31");
    const tenant = statement.lines.find((line) => line.tenancyId === "part")?.shareCents ?? 0;
    const owner = statement.lines
      .filter((line) => line.owner)
      .reduce((sum, line) => sum + line.shareCents, 0);
    expect(tenant).toBeGreaterThan(0);
    expect(tenant).toBeLessThan(8000);
    expect(owner).toBeGreaterThan(2000);
  });

  it("excludes administration and repairs", () => {
    expect(categoryIsChargeable("administration")).toBe(false);
    expect(categoryIsChargeable("repairs")).toBe(false);
    expect(categoryIsChargeable("water")).toBe(true);
    const data = base();
    data.costBills.push({
      id: "admin",
      propertyId: "p1",
      category: "administration",
      amountCents: 5000,
      periodStart: "2026-01-01",
      periodEnd: "2026-12-31",
      receiptDocumentId: null,
      heatingManualCents: null,
    });
    const statement = buildDraftStatement(data, data.properties[0]!, "2026-01-01", "2026-12-31");
    expect(statement.billCents).toBe(10000);
  });

  it("marks flat-rate tenancies and keeps rounding equal to the bill", () => {
    const data = base();
    data.properties[0]!.units[0]!.nebenkostenKind = "flat";
    data.tenancies = [tenancy({ id: "flat", unitId: "apt", tenantName: "Flat tenant" })];
    const statement = buildDraftStatement(data, data.properties[0]!, "2026-01-01", "2026-12-31");
    expect(statement.lines.find((line) => line.tenancyId === "flat")?.flatRate).toBe(true);
    expect(splitCents(100, [1, 1, 1]).reduce((sum, value) => sum + value, 0)).toBe(100);
    expect(statement.lines.reduce((sum, line) => sum + line.shareCents, 0)).toBe(
      statement.billCents,
    );
  });

  it("shows only one tenant and the deadline twelve months after the period", () => {
    const data = base();
    data.tenancies = [
      tenancy({ id: "ra", unitId: "room-a", tenantName: "Room A tenant" }),
      tenancy({ id: "rb", unitId: "room-b", tenantName: "Room B tenant" }),
    ];
    const statement = buildDraftStatement(data, data.properties[0]!, "2026-01-01", "2026-12-31");
    const one = statementForTenant(statement, "ra");
    expect(one.lines).toHaveLength(1);
    expect(one.lines[0]?.tenantName).toBe("Room A tenant");
    expect(statement.deadline).toBe("2027-12-31");
  });

  it("migrates saved landlord data without losing tenancies", () => {
    const migrated = readLandlordData({ version: 5, properties: [], tenancies: [] });
    expect(migrated.version).toBe(LANDLORD_SCHEMA_VERSION);
    expect(migrated.costBills).toEqual([]);
  });
});
