import { IDBFactory } from "fake-indexeddb";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { landlordRepository } from "../landlord/db";
import { unitHref } from "../landlord/unitFile";
import { LANDLORD_SCHEMA_VERSION, readLandlordData, type Enquiry } from "../landlord/schema";
import { overlappingOtherUnits, viewingIcs } from "../landlord/calendar";
import { LANG_KEY } from "../i18n/lang";

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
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

function enquiry(partial: Partial<Enquiry> & Pick<Enquiry, "id" | "unitId" | "name">): Enquiry {
  return {
    email: "",
    phone: "030 000000",
    portal: "ImmoScout24",
    date: "2026-12-20",
    note: "",
    status: "new",
    ...partial,
  };
}

async function openUnit(unitId: string) {
  window.history.pushState(null, "", unitHref(unitId));
  render(<App />);
  await screen.findByRole("heading", { name: "Enquiries and viewings" });
}

describe("APF-22 enquiries and viewings", () => {
  it("adds and edits an enquiry", async () => {
    await seed();
    await openUnit("apt");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Sam Sample" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "sam@example.test" } });
    fireEvent.change(screen.getByLabelText("Portal"), { target: { value: "Kleinanzeigen" } });
    fireEvent.click(screen.getByRole("button", { name: "Save enquiry" }));
    await screen.findByText("Enquiry saved.");
    expect(screen.getAllByText("Sam Sample").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Sam Sample Edited" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(async () => {
      const data = await landlordRepository.load();
      expect(data.enquiries[0]?.name).toBe("Sam Sample Edited");
    });
  });

  it("requires an email address or a phone number", async () => {
    await seed();
    await openUnit("apt");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "No Contact" } });
    fireEvent.click(screen.getByRole("button", { name: "Save enquiry" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Please enter an email address or a phone number.",
    );
    expect((await landlordRepository.load()).enquiries).toHaveLength(0);
  });

  it("shows room enquiries on the apartment, labelled with the room name", async () => {
    await seed();
    await landlordRepository.saveEnquiry(
      enquiry({ id: "e-room", unitId: "room-a", name: "Room Person" }),
    );
    await openUnit("apt");
    const heading = screen.getByRole("heading", {
      name: "Enquiries for the rooms of this apartment",
    });
    const section = heading.parentElement!;
    expect(within(section).getByText("Room Person")).toBeTruthy();
    expect(within(section).getByText("(Garden room A)")).toBeTruthy();
  });

  it("schedules a group viewing and marks linked enquiries", async () => {
    await seed();
    await landlordRepository.saveEnquiry(
      enquiry({ id: "e1", unitId: "apt", name: "Alex Example" }),
    );
    await landlordRepository.saveEnquiry(
      enquiry({ id: "e2", unitId: "apt", name: "Bea Beispiel" }),
    );
    await openUnit("apt");
    fireEvent.change(screen.getByLabelText("Viewing date"), { target: { value: "2027-01-10" } });
    fireEvent.change(screen.getByLabelText("Viewing time"), { target: { value: "15:00" } });
    fireEvent.click(screen.getByLabelText("Alex Example"));
    fireEvent.click(screen.getByLabelText("Bea Beispiel"));
    fireEvent.click(screen.getByRole("button", { name: "Save viewing" }));
    await screen.findByText("Viewing saved.");
    const data = await landlordRepository.load();
    expect(data.viewings).toHaveLength(1);
    expect(data.viewings[0]?.enquiryIds.sort()).toEqual(["e1", "e2"]);
    expect(data.enquiries.every((e) => e.status === "viewingScheduled")).toBe(true);
  });

  it("warns about overlapping viewings for different units but still saves", async () => {
    await seed();
    await landlordRepository.saveViewing({
      id: "v-other",
      unitId: "other",
      date: "2027-01-10",
      time: "15:00",
      durationMinutes: 30,
      enquiryIds: [],
    });
    await openUnit("apt");
    fireEvent.change(screen.getByLabelText("Viewing date"), { target: { value: "2027-01-10" } });
    fireEvent.change(screen.getByLabelText("Viewing time"), { target: { value: "15:15" } });
    fireEvent.click(screen.getByRole("button", { name: "Save viewing" }));
    expect(await screen.findByText(/overlaps a viewing for Courtyard apartment/)).toBeTruthy();
    expect((await landlordRepository.load()).viewings).toHaveLength(2);
  });

  it("exports a viewing without the other attendees' details", () => {
    const ics = viewingIcs(
      {
        id: "v1",
        unitId: "apt",
        date: "2027-01-10",
        time: "15:00",
        durationMinutes: 45,
        enquiryIds: ["e1", "e2"],
      },
      {
        summary: "Viewing Garden apartment",
        location: "Beispielstraße 1, 10115 Berlin",
        description:
          "Viewing of Garden apartment. This file contains no details of the people interested.",
      },
      new Date("2026-12-31T10:00:00Z"),
    );
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("DTSTART:20270110T150000");
    expect(ics).toContain("DTEND:20270110T154500");
    expect(ics).not.toContain("Alex");
    expect(ics).not.toContain("Bea");
    expect(ics).not.toContain("example.test");
    const clash = overlappingOtherUnits(
      {
        id: "a",
        unitId: "apt",
        date: "2027-01-10",
        time: "15:00",
        durationMinutes: 30,
        enquiryIds: [],
      },
      [
        {
          id: "b",
          unitId: "other",
          date: "2027-01-10",
          time: "15:20",
          durationMinutes: 30,
          enquiryIds: [],
        },
        {
          id: "c",
          unitId: "apt",
          date: "2027-01-10",
          time: "15:00",
          durationMinutes: 30,
          enquiryIds: [],
        },
      ],
    );
    expect(clash.map((v) => v.id)).toEqual(["b"]);
  });

  it("persists enquiries and migrates older landlord data without loss", async () => {
    await seed();
    await landlordRepository.saveEnquiry(
      enquiry({ id: "e1", unitId: "apt", name: "Persisted Person" }),
    );
    const loaded = await landlordRepository.load();
    expect(loaded.enquiries[0]?.name).toBe("Persisted Person");
    expect(loaded.version).toBe(LANDLORD_SCHEMA_VERSION);

    const older = {
      version: 2,
      properties: loaded.properties,
      documents: [],
    };
    const migrated = readLandlordData(older);
    expect(migrated.version).toBe(LANDLORD_SCHEMA_VERSION);
    expect(migrated.properties).toEqual(loaded.properties);
    expect(migrated.enquiries).toEqual([]);
    expect(migrated.viewings).toEqual([]);
  });
});
