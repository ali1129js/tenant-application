import { IDBFactory } from "fake-indexeddb";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { LANDLORD_DB_NAME, landlordRepository } from "../landlord/db";
import { depositTooHigh, warmmieteCents } from "../landlord/unitFile";
import {
  LANDLORD_SCHEMA_VERSION,
  parseMoney,
  readLandlordData,
  type Unit,
} from "../landlord/schema";
import { LANG_KEY } from "../i18n/lang";

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  localStorage.setItem(LANG_KEY, JSON.stringify("en"));
});

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function seed() {
  await landlordRepository.saveProperty({
    id: "p1",
    name: "Example House",
    street: "Beispielstraße",
    houseNumber: "1",
    postalCode: "10115",
    city: "Berlin",
  });
  const base = { use: "residential" as const, floor: "Attic", area: 20, ownerOccupied: false };
  await landlordRepository.saveUnit("p1", {
    ...base,
    id: "attic",
    name: "Attic apartment",
    type: "apartment",
    area: 60,
    parentId: null,
  });
  await landlordRepository.saveUnit("p1", {
    ...base,
    id: "room-1",
    name: "Attic room 1",
    type: "room",
    parentId: "attic",
  });
  await landlordRepository.saveUnit("p1", {
    ...base,
    id: "room-2",
    name: "Attic room 2",
    type: "room",
    parentId: "attic",
  });
  await landlordRepository.saveUnit("p1", {
    ...base,
    id: "cellar-room",
    name: "Cellar room",
    type: "room",
    floor: "Basement",
    parentId: null,
  });
}

async function openUnit(id: string) {
  window.history.replaceState(null, "", "/tenant-application/?view=landlord&unit=" + id);
  const view = render(<App />);
  await screen.findByRole("heading", { level: 1 });
  return view;
}

const units = async () => (await landlordRepository.load()).properties[0]!.units;
const byId = async (id: string) => (await units()).find((u) => u.id === id)!;

async function saveFile(id: string, expected: Partial<Unit>) {
  fireEvent.click(screen.getByRole("button", { name: "Save unit file" }));
  await waitFor(async () => expect(await byId(id)).toMatchObject(expected));
}

describe("unit file (APF-18)", () => {
  it("opens a unit file from the property list and saves its details with a calculated Warmmiete", async () => {
    await seed();
    window.history.replaceState(null, "", "/tenant-application/?view=landlord");
    render(<App />);
    fireEvent.click(await screen.findByRole("link", { name: "Open the file of Attic apartment" }));
    expect(window.location.search).toBe("?view=landlord&unit=attic");
    await screen.findByRole("heading", { level: 1, name: "Attic apartment" });

    fill("Unit code (optional)", "DG-1");
    fill("Kaltmiete (€ per month)", "650,50");
    fill("Nebenkosten (€ per month)", "120.25");
    fill("Deposit (€)", "1.500");
    fill("Available from", "2027-02-01");
    fill("Furnishing", "Partly furnished");
    fill("Shared facilities", "Shared kitchen and bathroom");
    fill("Private notes", "Keys with the owner");
    await saveFile("attic", { code: "DG-1" });

    const saved = await byId("attic");
    expect(saved).toMatchObject({
      code: "DG-1",
      kaltmieteCents: 65050,
      nebenkostenCents: 12025,
      depositCents: 150000,
      availableFrom: "2027-02-01",
      furnishing: "Partly furnished",
      sharedFacilities: "Shared kitchen and bathroom",
      privateNotes: "Keys with the owner",
    });
    expect(screen.getByTestId("warmmiete")).toHaveTextContent("€770.75");
    expect(screen.queryByText(/higher than 3 monthly/)).toBeNull();

    fireEvent.click(screen.getByRole("link", { name: "Back to properties" }));
    expect(window.location.search).toBe("?view=landlord");
    expect(await screen.findByRole("region", { name: "Example House" })).toBeInTheDocument();
  });

  it("treats included Nebenkosten as part of the Kaltmiete and warns about a high residential deposit", async () => {
    await seed();
    await openUnit("room-1");
    await screen.findByRole("heading", { level: 1, name: "Attic room 1" });
    fill("Kaltmiete (€ per month)", "400");
    fireEvent.change(screen.getByLabelText("Nebenkosten type"), { target: { value: "included" } });
    expect(screen.queryByLabelText("Nebenkosten (€ per month)")).toBeNull();
    fill("Deposit (€)", "1200.01");
    await saveFile("room-1", { depositCents: 120001 });
    expect(screen.getByTestId("warmmiete")).toHaveTextContent("€400.00");
    expect(screen.getByText(/higher than 3 monthly Kaltmieten/)).toBeInTheDocument();

    fill("Deposit (€)", "1200");
    await saveFile("room-1", { depositCents: 120000 });
    expect(screen.queryByText(/higher than 3 monthly Kaltmieten/)).toBeNull();
  });

  it("keeps apartment and room prices independent", async () => {
    await seed();
    await landlordRepository.saveUnitFile("attic", {
      ...(await byId("attic")),
      kaltmieteCents: 90000,
    });
    await openUnit("room-1");
    await screen.findByRole("heading", { level: 1, name: "Attic room 1" });
    fill("Kaltmiete (€ per month)", "350");
    await saveFile("room-1", { kaltmieteCents: 35000 });
    expect((await byId("room-1")).kaltmieteCents).toBe(35000);
    expect((await byId("attic")).kaltmieteCents).toBe(90000);
    expect((await byId("room-2")).kaltmieteCents).toBeNull();
  });

  it("switches the preferred advertising mode of an apartment without changing prices", async () => {
    await seed();
    await openUnit("attic");
    await screen.findByRole("heading", { level: 1, name: "Attic apartment" });
    fill("Kaltmiete (€ per month)", "900");
    fireEvent.change(screen.getByLabelText("Preferred advertising"), {
      target: { value: "rooms" },
    });
    await saveFile("attic", { advertisingMode: "rooms" });
    expect((await byId("attic")).advertisingMode).toBe("rooms");
    expect(screen.getAllByText("Individual rooms").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Preferred advertising"), {
      target: { value: "whole" },
    });
    await saveFile("attic", { advertisingMode: "whole" });
    expect((await byId("attic")).advertisingMode).toBe("whole");
    expect((await byId("attic")).kaltmieteCents).toBe(90000);
  });

  it("rejects invalid amounts and keeps the saved values", async () => {
    await seed();
    await openUnit("cellar-room");
    await screen.findByRole("heading", { level: 1, name: "Cellar room" });
    fill("Kaltmiete (€ per month)", "300");
    await saveFile("cellar-room", { kaltmieteCents: 30000 });
    fill("Kaltmiete (€ per month)", "abc");
    fill("Deposit (€)", "-5");
    fireEvent.click(screen.getByRole("button", { name: "Save unit file" }));
    expect(await screen.findAllByRole("alert")).toHaveLength(2);
    expect((await byId("cellar-room")).kaltmieteCents).toBe(30000);
    expect((await byId("cellar-room")).depositCents).toBeNull();
  });

  it("keeps the unit file when the unit details are edited in the list", async () => {
    await seed();
    const room = await byId("cellar-room");
    await landlordRepository.saveUnitFile("cellar-room", { ...room, kaltmieteCents: 28000 });
    window.history.replaceState(null, "", "/tenant-application/?view=landlord");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit Cellar room" }));
    const form = screen.getByRole("form", { name: "Edit unit" });
    fireEvent.change(within(form).getByLabelText("Unit name"), {
      target: { value: "Cellar room A" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Edit unit" })).toBeNull());
    expect(await byId("cellar-room")).toMatchObject({
      name: "Cellar room A",
      kaltmieteCents: 28000,
    });
  });

  it("duplicates a room into the same apartment and an apartment with copies of its rooms", async () => {
    await seed();
    const room = await byId("room-1");
    await landlordRepository.saveUnitFile("room-1", {
      ...room,
      kaltmieteCents: 31000,
      code: "DG-Z1",
    });
    await openUnit("room-1");
    await screen.findByRole("heading", { level: 1, name: "Attic room 1" });
    fireEvent.click(screen.getByRole("button", { name: "Duplicate unit" }));
    await screen.findByRole("heading", { level: 1, name: "Attic room 1 (copy)" });
    const copyId = new URLSearchParams(window.location.search).get("unit")!;
    expect(copyId).not.toBe("room-1");
    expect(await byId(copyId)).toMatchObject({
      parentId: "attic",
      kaltmieteCents: 31000,
      code: "DG-Z1",
    });

    const before = (await units()).map((u) => u.id);
    await landlordRepository.duplicateUnit("attic", "(copy)");
    const after = await units();
    const added = after.filter((u) => !before.includes(u.id));
    expect(added).toHaveLength(4);
    const apartmentCopy = added.find((u) => u.type === "apartment")!;
    expect(apartmentCopy.parentId).toBeNull();
    const roomCopies = added.filter((u) => u.parentId === apartmentCopy.id);
    expect(roomCopies.map((u) => u.name).sort()).toEqual([
      "Attic room 1",
      "Attic room 1 (copy)",
      "Attic room 2",
    ]);
    expect(new Set(after.map((u) => u.id)).size).toBe(after.length);
  });

  it("archives and restores an apartment together with its rooms after confirmation", async () => {
    await seed();
    await openUnit("attic");
    await screen.findByRole("heading", { level: 1, name: "Attic apartment" });
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect((await byId("attic")).archived).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    const group = screen.getByRole("group", { name: /Archive Attic apartment/ });
    fireEvent.click(within(group).getByRole("button", { name: "Archive" }));
    await screen.findByText("Archived");
    expect((await units()).map((u) => [u.id, u.archived])).toEqual([
      ["attic", true],
      ["room-1", true],
      ["room-2", true],
      ["cellar-room", false],
    ]);

    fireEvent.click(screen.getByRole("link", { name: "Back to properties" }));
    const region = await screen.findByRole("region", { name: "Example House" });
    expect(
      within(within(region).getByRole("list", { name: "Units of Example House" })).queryByText(
        "Attic apartment",
      ),
    ).toBeNull();
    expect(within(region).getByText("Cellar room")).toBeInTheDocument();
    expect(within(region).getByText("Archived units (1)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Open the file of Attic apartment" }));
    fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
    fireEvent.click(
      within(screen.getByRole("group", { name: /Restore Attic apartment/ })).getByRole("button", {
        name: "Restore",
      }),
    );
    await screen.findByText("Unit restored.");
    expect((await units()).every((u) => !u.archived)).toBe(true);
    expect(await units()).toHaveLength(4);
  });

  it("shows a message for an unknown unit id", async () => {
    await seed();
    await openUnit("does-not-exist");
    expect(await screen.findByRole("alert")).toHaveTextContent("Unit not found");
    fireEvent.click(screen.getByRole("link", { name: "Back to properties" }));
    expect(await screen.findByRole("region", { name: "Example House" })).toBeInTheDocument();
  });

  it("migrates APF-17 data by giving every unit empty file values and keeps all details", () => {
    const v1 = {
      version: 1,
      properties: [
        {
          id: "p1",
          name: "Example House",
          street: "Beispielstraße",
          houseNumber: "1",
          postalCode: "10115",
          city: "Berlin",
          units: [
            {
              id: "attic",
              name: "Attic apartment",
              type: "apartment",
              use: "residential",
              floor: "Attic",
              area: 60,
              ownerOccupied: false,
              parentId: null,
            },
            {
              id: "cellar-room",
              name: "Cellar room",
              type: "room",
              use: "residential",
              floor: "Basement",
              area: 14,
              ownerOccupied: false,
              parentId: null,
            },
          ],
        },
      ],
    };
    const migrated = readLandlordData(v1);
    expect(migrated.version).toBe(LANDLORD_SCHEMA_VERSION);
    expect(migrated.properties[0]!.units[1]).toEqual({
      ...v1.properties[0]!.units[1],
      code: "",
      kaltmieteCents: null,
      nebenkostenKind: "advance",
      nebenkostenCents: null,
      depositCents: null,
      availableFrom: "",
      furnishing: "",
      sharedFacilities: "",
      privateNotes: "",
      advertisingMode: "whole",
      archived: false,
      listingPostings: [],
      listingChangedAt: "",
    });
    expect(migrated.properties[0]!.energy.type).toBe("");
    expect(migrated.properties[0]!.units[1]!.parentId).toBeNull();
    expect(() =>
      readLandlordData({ version: LANDLORD_SCHEMA_VERSION + 1, properties: [] }),
    ).toThrow();
  });

  it("persists migrated APF-17 data in IndexedDB on the next save", async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(LANDLORD_DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("workspace");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("open failed"));
    });
    await new Promise<void>((resolve) => {
      const tx = db.transaction("workspace", "readwrite");
      tx.objectStore("workspace").put(
        {
          version: 1,
          properties: [
            {
              id: "p1",
              name: "Example House",
              street: "Beispielstraße",
              houseNumber: "1",
              postalCode: "10115",
              city: "Berlin",
              units: [
                {
                  id: "u1",
                  name: "Old flat",
                  type: "apartment",
                  use: "residential",
                  floor: "1",
                  area: 50,
                  ownerOccupied: false,
                  parentId: null,
                },
              ],
            },
          ],
        },
        "current",
      );
      tx.oncomplete = () => resolve();
    });
    db.close();
    const loaded = await landlordRepository.load();
    expect(loaded.version).toBe(LANDLORD_SCHEMA_VERSION);
    expect(loaded.properties[0]!.units[0]).toMatchObject({
      name: "Old flat",
      kaltmieteCents: null,
    });
    await landlordRepository.saveUnitFile("u1", { ...loaded.properties[0]!.units[0]!, code: "A1" });
    expect((await landlordRepository.load()).properties[0]!.units[0]).toMatchObject({
      code: "A1",
      area: 50,
    });
  });
});

describe("money input (APF-18)", () => {
  it.each([
    ["", null],
    ["650", 65000],
    ["650,5", 65050],
    ["650.50", 65050],
    ["1.234,56", 123456],
    ["1,234.56", 123456],
    ["1.250", 125000],
    ["1,250", 125000],
    ["€ 99,99", 9999],
    ["0", 0],
  ])("reads %j as %j cents", (input, cents) => {
    expect(parseMoney(input)).toEqual({ ok: true, cents });
  });

  it.each(["-5", "abc", "1.2.3,4,5", "1,2345", "1e3", "1,23,456"])("rejects %j", (input) => {
    expect(parseMoney(input)).toEqual({ ok: false });
  });

  it("calculates Warmmiete and the deposit warning from the data file limit", () => {
    const unit = {
      use: "residential",
      kaltmieteCents: 50000,
      nebenkostenKind: "flat",
      nebenkostenCents: 8000,
      depositCents: 150000,
    } as Unit;
    expect(warmmieteCents(unit)).toBe(58000);
    expect(depositTooHigh(unit)).toBe(false);
    expect(depositTooHigh({ ...unit, depositCents: 150001 })).toBe(true);
    expect(depositTooHigh({ ...unit, depositCents: 999999, use: "non-residential" })).toBe(false);
    expect(warmmieteCents({ ...unit, kaltmieteCents: null })).toBeNull();
  });
});
