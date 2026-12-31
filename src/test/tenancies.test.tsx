import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { landlordRepository } from "../landlord/db";
import { monthlyTotalCents } from "../landlord/occupancy";
import { LANDLORD_SCHEMA_VERSION, readLandlordData, type Tenancy } from "../landlord/schema";
import { checkBackupText } from "../landlord/backup";

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
});

async function seed() {
  await landlordRepository.saveProperty({
    id: "p1",
    name: "Demo Wohnen GmbH house",
    street: "Beispielstraße",
    houseNumber: "1",
    postalCode: "10115",
    city: "Berlin",
  });
  const base = { use: "residential" as const, floor: "1", ownerOccupied: false };
  await landlordRepository.saveUnit("p1", {
    ...base,
    id: "apt",
    name: "Garden apartment",
    type: "apartment",
    area: 70,
    parentId: null,
  });
  await landlordRepository.saveUnit("p1", {
    ...base,
    id: "room-a",
    name: "Garden room A",
    type: "room",
    area: 16,
    parentId: "apt",
  });
  await landlordRepository.saveUnit("p1", {
    ...base,
    id: "room-b",
    name: "Garden room B",
    type: "room",
    area: 14,
    parentId: "apt",
  });
  await landlordRepository.saveUnit("p1", {
    ...base,
    id: "other",
    name: "Courtyard apartment",
    type: "apartment",
    area: 55,
    parentId: null,
  });
  await landlordRepository.saveUnitFile("apt", {
    code: "A1",
    kaltmieteCents: 80000,
    nebenkostenKind: "advance",
    nebenkostenCents: 15000,
    depositCents: 160000,
    availableFrom: "2027-02-01",
    furnishing: "",
    sharedFacilities: "",
    privateNotes: "",
    advertisingMode: "whole",
  });
}

function tenancy(over: Partial<Tenancy> & Pick<Tenancy, "id" | "unitId">): Tenancy {
  return {
    applicationId: null,
    tenantName: "Sam Sample",
    tenantAddress: "",
    tenantEmail: "",
    tenantPhone: "",
    startDate: "2027-02-01",
    endDate: "",
    rentCents: 80000,
    nebenkostenCents: 15000,
    depositKind: "fixed",
    depositCents: 160000,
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
    status: "draft",
    listingReview: false,
    ...over,
  };
}

describe("APF-24 tenancies", () => {
  it("prefills rent, Nebenkosten and deposit from the unit", async () => {
    await seed();
    const data = await landlordRepository.load();
    const unit = data.properties[0]!.units.find((item) => item.id === "apt")!;
    expect(unit.kaltmieteCents).toBe(80000);
    expect(unit.nebenkostenCents).toBe(15000);
    expect(unit.depositCents).toBe(160000);
    expect(unit.availableFrom).toBe("2027-02-01");
  });

  it("records an existing tenant entered directly", async () => {
    await seed();
    const saved = await landlordRepository.saveTenancy(
      tenancy({ id: "t1", unitId: "apt", tenantName: "Existing Tenant", applicationId: null }),
    );
    expect(saved.tenancies[0]?.tenantName).toBe("Existing Tenant");
    expect(saved.tenancies[0]?.applicationId).toBeNull();
    expect(JSON.stringify(saved.tenancies[0])).not.toMatch(/nationality|income/i);
  });

  it("calculates the monthly total", () => {
    expect(monthlyTotalCents(80000, 15000)).toBe(95000);
  });

  it("blocks finalising while the deposit is still to be agreed", async () => {
    await seed();
    await landlordRepository.saveTenancy(
      tenancy({ id: "t1", unitId: "apt", depositKind: "agreed" }),
    );
    await expect(landlordRepository.finaliseTenancy("t1")).rejects.toThrow(/deposit/i);
    await landlordRepository.saveTenancy(
      tenancy({ id: "t2", unitId: "other", depositKind: "none", depositCents: null }),
    );
    const done = await landlordRepository.finaliseTenancy("t2");
    expect(done.tenancies.find((item) => item.id === "t2")?.status).toBe("final");
  });

  it("blocks overlapping apartment and room tenancies in both directions", async () => {
    await seed();
    await landlordRepository.saveTenancy(tenancy({ id: "apt-t", unitId: "apt", status: "final" }));
    await landlordRepository.saveTenancy(tenancy({ id: "room-t", unitId: "room-a" }));
    await expect(landlordRepository.finaliseTenancy("room-t")).rejects.toThrow(/Garden apartment/);

    await landlordRepository.deleteTenancy("apt-t");
    await landlordRepository.finaliseTenancy("room-t");
    await landlordRepository.saveTenancy(tenancy({ id: "apt-2", unitId: "apt" }));
    await expect(landlordRepository.finaliseTenancy("apt-2")).rejects.toThrow(/Garden room A/);
  });

  it("allows different rooms on the same dates and independent apartments", async () => {
    await seed();
    await landlordRepository.saveTenancy(tenancy({ id: "a", unitId: "room-a", status: "final" }));
    await landlordRepository.saveTenancy(tenancy({ id: "b", unitId: "room-b" }));
    const rooms = await landlordRepository.finaliseTenancy("b");
    expect(rooms.tenancies.filter((item) => item.status === "final")).toHaveLength(2);
    await landlordRepository.saveTenancy(tenancy({ id: "c", unitId: "other" }));
    const other = await landlordRepository.finaliseTenancy("c");
    expect(other.tenancies.find((item) => item.id === "c")?.status).toBe("final");
  });

  it("allows consecutive tenancies and treats an open end as continuing", async () => {
    await seed();
    await landlordRepository.saveTenancy(
      tenancy({
        id: "first",
        unitId: "other",
        startDate: "2027-01-01",
        endDate: "2027-01-31",
        status: "final",
      }),
    );
    await landlordRepository.saveTenancy(
      tenancy({ id: "next", unitId: "other", startDate: "2027-02-01", endDate: "" }),
    );
    const saved = await landlordRepository.finaliseTenancy("next");
    expect(saved.tenancies.find((item) => item.id === "next")?.status).toBe("final");
    await landlordRepository.saveTenancy(
      tenancy({ id: "later", unitId: "other", startDate: "2027-06-01" }),
    );
    await expect(landlordRepository.finaliseTenancy("later")).rejects.toThrow(/Overlaps/);
  });

  it("keeps one of two simultaneous overlapping saves from being finalised", async () => {
    await seed();
    await landlordRepository.saveTenancy(tenancy({ id: "one", unitId: "other" }));
    await landlordRepository.saveTenancy(tenancy({ id: "two", unitId: "other" }));
    const results = await Promise.allSettled([
      landlordRepository.finaliseTenancy("one"),
      landlordRepository.finaliseTenancy("two"),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
  });

  it("blocks archiving a unit with a current or future tenancy", async () => {
    await seed();
    await landlordRepository.saveTenancy(
      tenancy({ id: "future", unitId: "other", startDate: "2027-03-01", status: "final" }),
    );
    await expect(landlordRepository.setUnitArchived("other", true)).rejects.toThrow(
      /current or future/,
    );
  });

  it("migrates older saved data and rejects a conflicting import", async () => {
    const migrated = readLandlordData({ version: 4, properties: [] });
    expect(migrated.version).toBe(LANDLORD_SCHEMA_VERSION);
    expect(migrated.tenancies).toEqual([]);
    await seed();
    const data = await landlordRepository.load();
    const conflicting = {
      ...data,
      tenancies: [
        tenancy({ id: "x", unitId: "apt", status: "final" }),
        tenancy({ id: "y", unitId: "room-a", status: "final" }),
      ],
    };
    const { createBackup } = await import("../landlord/backup");
    const { backupStorage } = await import("../landlord/db");
    await backupStorage.replaceAll(conflicting, new Map());
    const backup = await createBackup();
    const text = JSON.stringify(backup);
    const checked = await checkBackupText(text);
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.problem).toBe("conflicting-tenancies");
  });
});
