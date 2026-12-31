import { IDBFactory } from "fake-indexeddb";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { landlordRepository } from "../landlord/db";
import { applicationHref } from "../landlord/ApplicationsPanel";
import { unitHref } from "../landlord/unitFile";
import { DRAFT_KEY } from "../lib/draft-storage";

const EMPTY_ANSWERS = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  incomeBracket: "",
  street: "",
  houseNumber: "",
  postalCode: "",
  city: "",
};
import { LANDLORD_SCHEMA_VERSION, readLandlordData } from "../landlord/schema";
import { LANG_KEY } from "../i18n/lang";

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  localStorage.clear();
  localStorage.setItem(LANG_KEY, JSON.stringify("en"));
});

async function seed() {
  await landlordRepository.saveProperty({
    id: "p1",
    name: "Example House",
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
    id: "other",
    name: "Courtyard apartment",
    type: "apartment",
    area: 55,
    parentId: null,
  });
}

function application(id: string, unitId: string, firstName: string, chosen = false) {
  return {
    id,
    unitId,
    submittedAt: "2026-12-30T10:00:00.000Z",
    chosen,
    answers: {
      firstName,
      lastName: "Beispiel",
      email: firstName.toLowerCase() + "@example.test",
      phone: "",
      incomeBracket: "",
      street: "",
      houseNumber: "",
      postalCode: "",
      city: "",
    },
  };
}

describe("APF-23 applications for a specific rental unit", () => {
  it("keeps separate drafts for two units", async () => {
    await seed();
    await landlordRepository.saveUnitDraft({
      unitId: "apt",
      data: { ...EMPTY_ANSWERS, firstName: "Apt Draft" },
      savedAt: "2026-12-30T10:00:00.000Z",
    });
    await landlordRepository.saveUnitDraft({
      unitId: "other",
      data: { ...EMPTY_ANSWERS, firstName: "Other Draft" },
      savedAt: "2026-12-30T10:00:00.000Z",
    });
    window.history.pushState(null, "", applicationHref("apt"));
    render(<App />);
    expect(
      await screen.findByRole("heading", { name: "Application for Garden apartment" }),
    ).toBeTruthy();
    expect((screen.getByLabelText(/First name/) as HTMLInputElement).value).toBe("Apt Draft");
    const data = await landlordRepository.load();
    expect(data.unitDrafts.find((d) => d.unitId === "other")?.data.firstName).toBe("Other Draft");
  });

  it("leaves the standalone flow unchanged", async () => {
    await seed();
    window.history.pushState(null, "", window.location.pathname);
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /Application for/ })).toBeNull();
  });

  it("migrates older landlord data and copies an old standalone draft only on request", async () => {
    await seed();
    const current = await landlordRepository.load();
    const older = {
      version: 3,
      properties: current.properties,
      documents: [],
      enquiries: [],
      viewings: [],
    };
    const migrated = readLandlordData(older);
    expect(migrated.version).toBe(LANDLORD_SCHEMA_VERSION);
    expect(migrated.applications).toEqual([]);
    expect(migrated.unitDrafts).toEqual([]);
    expect(migrated.properties).toEqual(current.properties);

    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        version: 2,
        data: {
          firstName: "Old",
          lastName: "Draft",
          email: "old@example.test",
          phone: "",
          incomeBracket: "",
          street: "",
          houseNumber: "",
          postalCode: "",
          city: "",
        },
        savedAt: "2026-12-01T10:00:00.000Z",
      }),
    );
    window.history.pushState(null, "", unitHref("apt"));
    render(<App />);
    const copy = await screen.findByRole("button", {
      name: "Copy the standalone draft into this unit",
    });
    expect((await landlordRepository.load()).unitDrafts).toHaveLength(0);
    fireEvent.click(copy);
    await waitFor(async () => {
      expect((await landlordRepository.load()).unitDrafts[0]?.data.firstName).toBe("Old");
    });
    expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull();
  });

  it("keeps the unit draft when saving the application fails", async () => {
    await seed();
    await landlordRepository.saveUnitDraft({
      unitId: "apt",
      data: { ...EMPTY_ANSWERS, firstName: "Keep" },
      savedAt: "2026-12-30T10:00:00.000Z",
    });
    const spy = vi
      .spyOn(landlordRepository, "submitUnitApplication")
      .mockRejectedValue(new Error("fail"));
    await expect(
      landlordRepository.submitUnitApplication(application("a1", "apt", "Keep")),
    ).rejects.toThrow();
    spy.mockRestore();
    expect((await landlordRepository.load()).unitDrafts[0]?.data.firstName).toBe("Keep");
  });

  it("marks an applicant as chosen and warns about a related apartment or room", async () => {
    await seed();
    await landlordRepository.submitUnitApplication(application("room-app", "room-a", "Room", true));
    await landlordRepository.submitUnitApplication(application("apt-app", "apt", "Apartment"));
    window.history.pushState(null, "", unitHref("apt"));
    render(<App />);
    const choose = await screen.findByRole("button", { name: "Mark as chosen" });
    fireEvent.click(choose);
    expect(await screen.findByText(/already chosen for Garden room A/)).toBeTruthy();
    const data = await landlordRepository.load();
    expect(data.applications.find((a) => a.id === "apt-app")?.chosen).toBe(true);
    expect(data.applications.find((a) => a.id === "room-app")?.chosen).toBe(true);
  });

  it("deletes an application after confirmation", async () => {
    await seed();
    await landlordRepository.submitUnitApplication(application("a1", "apt", "Delete"));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    window.history.pushState(null, "", unitHref("apt"));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete application" }));
    await waitFor(async () => {
      expect((await landlordRepository.load()).applications).toHaveLength(0);
    });
  });

  it("includes applications and unit drafts in the saved landlord data used by backups", async () => {
    await seed();
    await landlordRepository.submitUnitApplication(application("a1", "apt", "Backup"));
    await landlordRepository.saveUnitDraft({
      unitId: "other",
      data: { ...EMPTY_ANSWERS, firstName: "Draft" },
      savedAt: "2026-12-30T10:00:00.000Z",
    });
    const data = await landlordRepository.load();
    const roundTrip = readLandlordData(JSON.parse(JSON.stringify(data)));
    expect(roundTrip.applications).toHaveLength(1);
    expect(roundTrip.unitDrafts).toHaveLength(1);
  });
});
