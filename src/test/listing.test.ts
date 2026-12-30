// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LANDLORD_DB_NAME, landlordRepository } from "../landlord/db";
import {
  advertisingModeMismatch,
  buildListing,
  copyToClipboard,
  postingNeedsUpdate,
} from "../landlord/listing";
import { readLandlordData, type DocumentRecord, type LandlordData } from "../landlord/schema";

async function deleteDb() {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(LANDLORD_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

beforeEach(deleteDb);
afterEach(async () => {
  vi.restoreAllMocks();
  await deleteDb();
});

async function seed(): Promise<LandlordData> {
  await landlordRepository.saveProperty({
    id: "p1",
    name: "Demo Haus",
    street: "Beispielweg",
    houseNumber: "7",
    postalCode: "12345",
    city: "Berlin",
  });
  const base = { floor: "DG", use: "residential" as const, ownerOccupied: false };
  await landlordRepository.saveUnit("p1", {
    id: "apt",
    name: "Dachgeschoss",
    type: "apartment",
    parentId: null,
    area: 60,
    ...base,
  });
  await landlordRepository.saveUnit("p1", {
    id: "room",
    name: "Zimmer 1",
    type: "room",
    parentId: "apt",
    area: 14,
    ...base,
  });
  await landlordRepository.saveUnitFile("apt", {
    code: "DG",
    kaltmieteCents: 80000,
    nebenkostenKind: "advance",
    nebenkostenCents: 15000,
    depositCents: 160000,
    availableFrom: "2027-02-01",
    furnishing: "teilmöbliert",
    sharedFacilities: "",
    privateNotes: "PRIVATE NOTE do not publish",
    advertisingMode: "rooms",
  });
  return landlordRepository.saveUnitFile("room", {
    code: "Z1",
    kaltmieteCents: 35000,
    nebenkostenKind: "flat",
    nebenkostenCents: 5000,
    depositCents: 70000,
    availableFrom: "",
    furnishing: "möbliert",
    sharedFacilities: "Küche, Bad",
    privateNotes: "PRIVATE ROOM NOTE",
    advertisingMode: "whole",
  });
}

const find = (data: LandlordData, id: string) =>
  data.properties[0]!.units.find((u) => u.id === id)!;

describe("APF-21 copy-ready listings", () => {
  it("builds fields and uses each unit's own prices", async () => {
    const data = await seed();
    const p = data.properties[0]!;
    const apt = buildListing(data, p, find(data, "apt"), "immoscout24", "de", {
      includeAddress: false,
      today: "2026-12-30",
    });
    const room = buildListing(data, p, find(data, "room"), "kleinanzeigen", "de", {
      includeAddress: false,
      today: "2026-12-30",
    });
    expect(apt.kind).toBe("whole");
    expect(apt.text).toContain("800,00");
    expect(apt.text).not.toContain("350,00");
    expect(room.kind).toBe("room");
    expect(room.text).toContain("350,00");
    expect(room.text).toContain("Teil der Wohnung: Dachgeschoss");
    expect(room.text).toContain("Küche, Bad");
    const en = buildListing(data, p, find(data, "room"), "generic", "en", {
      includeAddress: false,
      today: "2026-12-30",
    });
    expect(en.text).toContain("Part of the apartment");
  });

  it("warns when the unit does not match the apartment's advertising mode", async () => {
    const data = await seed();
    const p = data.properties[0]!;
    expect(advertisingModeMismatch(p, find(data, "apt"))).toBe(true);
    expect(advertisingModeMismatch(p, find(data, "room"))).toBe(false);
    const listing = buildListing(data, p, find(data, "apt"), "generic", "en", {
      includeAddress: false,
      today: "2026-12-30",
    });
    expect(listing.warnings).toContain("mode-mismatch");
  });

  it("warns about missing and expired energy details", async () => {
    let data = await seed();
    let listing = buildListing(data, data.properties[0]!, find(data, "room"), "generic", "de", {
      includeAddress: false,
      today: "2026-12-30",
    });
    expect(listing.warnings).toContain("energy-missing");
    data = await landlordRepository.saveEnergy("p1", {
      type: "consumption",
      finalEnergyValue: 120,
      heatingSource: "Gas",
      yearBuilt: 1990,
      efficiencyClass: "D",
      expiryDate: "2026-01-01",
    });
    listing = buildListing(data, data.properties[0]!, find(data, "room"), "generic", "de", {
      includeAddress: false,
      today: "2026-12-30",
    });
    expect(listing.warnings).not.toContain("energy-missing");
    expect(listing.warnings).toContain("energy-expired");
    expect(listing.text).toContain("Gas");
  });

  it("hides the street address unless the landlord includes it", async () => {
    const data = await seed();
    const p = data.properties[0]!;
    const hidden = buildListing(data, p, find(data, "apt"), "generic", "de", {
      includeAddress: false,
      today: "2026-12-30",
    });
    const shown = buildListing(data, p, find(data, "apt"), "generic", "de", {
      includeAddress: true,
      today: "2026-12-30",
    });
    expect(hidden.text).not.toContain("Beispielweg");
    expect(hidden.text).toContain("12345 Berlin");
    expect(shown.text).toContain("Beispielweg 7");
  });

  it("never includes private notes or private documents", async () => {
    await seed();
    const priv: DocumentRecord = {
      id: "priv",
      ownerType: "unit",
      ownerId: "room",
      name: "mietvertrag-privat.pdf",
      mimeType: "application/pdf",
      sizeBytes: 10,
      category: "contract",
      documentDate: "",
      expiryDate: "",
      isListingPhoto: false,
      photoOrder: 0,
      isCover: false,
      createdAt: "2026-12-30T10:00:00.000Z",
    };
    const withDoc = await landlordRepository.addDocument(
      priv,
      new Blob(["%PDF-1.4"], { type: "application/pdf" }),
    );
    const listing = buildListing(
      withDoc,
      withDoc.properties[0]!,
      find(withDoc, "room"),
      "generic",
      "de",
      {
        includeAddress: true,
        today: "2026-12-30",
      },
    );
    expect(listing.text).not.toContain("PRIVATE");
    expect(listing.text).not.toContain("mietvertrag-privat");
    expect(listing.photos).toEqual([]);
  });

  it("marks recorded postings as needing an update after the unit or apartment changes", async () => {
    let data: LandlordData = await seed();
    data = await landlordRepository.addListingPosting("room", {
      id: "post1",
      portal: "Kleinanzeigen",
      link: "",
      postedAt: "2026-12-30",
      recordedAt: find(data, "room").listingChangedAt || new Date().toISOString(),
    });
    expect(postingNeedsUpdate(find(data, "room"), find(data, "room").listingPostings[0]!)).toBe(
      false,
    );
    await new Promise((resolve) => setTimeout(resolve, 25));
    const apt = find(data, "apt");
    data = await landlordRepository.saveUnit("p1", {
      ...apt,
      sharedFacilities: "Küche, Bad, Garten",
    });
    const room = find(data, "room");
    expect(postingNeedsUpdate(room, room.listingPostings[0]!)).toBe(true);
  });

  it("reports a copy failure so the text can be selected", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("denied")) },
    });
    expect(await copyToClipboard("text")).toBe(false);
  });

  it("migrates saved landlord data without the new listing fields", () => {
    const migrated = readLandlordData({
      version: 2,
      properties: [
        {
          id: "p1",
          name: "Demo Haus",
          street: "Beispielweg",
          houseNumber: "7",
          postalCode: "12345",
          city: "Berlin",
          units: [
            {
              id: "u1",
              name: "Keller",
              type: "basement",
              use: "residential",
              floor: "KG",
              area: 20,
              ownerOccupied: false,
              parentId: null,
              privateNotes: "kept",
            },
          ],
        },
      ],
    });
    expect(migrated.properties[0]!.energy.heatingSource).toBe("");
    expect(migrated.properties[0]!.units[0]!.listingPostings).toEqual([]);
    expect(migrated.properties[0]!.units[0]!.privateNotes).toBe("kept");
  });
});
