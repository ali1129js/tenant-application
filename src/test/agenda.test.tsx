import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgendaPanel } from "../landlord/AgendaPanel";
import { buildAgenda, localDay } from "../landlord/agenda";
import { landlordRepository, type LandlordRepository } from "../landlord/db";
import { LandlordApp } from "../landlord/LandlordApp";
import { LANDLORD_SCHEMA_VERSION, LandlordDataSchema } from "../landlord/schema";
import { I18nContext } from "../i18n/useI18n";
import { createI18n } from "../i18n/strings";

const unit = (id: string, name: string) => ({
  id,
  name,
  type: "apartment",
  use: "residential",
  floor: "1",
  area: 50,
  ownerOccupied: false,
  parentId: null,
});
const properties = [
  {
    id: "p1",
    name: "Linden House",
    street: "Beispielstraße",
    houseNumber: "1",
    postalCode: "10115",
    city: "Berlin",
    units: [unit("u1", "Flat 1"), unit("u2", "Flat 2")],
  },
  {
    id: "p2",
    name: "Oak House",
    street: "Musterweg",
    houseNumber: "2",
    postalCode: "10117",
    city: "Berlin",
    units: [unit("u3", "Flat 3")],
  },
];
const viewing = (id: string, unitId: string, date: string, time = "10:00") => ({
  id,
  unitId,
  date,
  time,
});
const tenancy = (
  id: string,
  unitId: string,
  startDate: string,
  endDate: string,
  status: "draft" | "final" = "final",
) => ({ id, unitId, tenantName: "Test Tenant", startDate, endDate, status });
const enquiry = (id: string, unitId: string, status = "new") => ({
  id,
  unitId,
  name: "Test Enquiry",
  date: "2027-03-20",
  status,
});

function data(extra: Record<string, unknown> = {}) {
  return LandlordDataSchema.parse({ version: LANDLORD_SCHEMA_VERSION, properties, ...extra });
}

const now = new Date(2027, 2, 25, 16, 0);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("APF-29 upcoming dates", () => {
  it.each([7, 30, 90])(
    "includes today through %i days ahead and excludes dates outside",
    (days) => {
      const start = new Date(2027, 0, 10, 0, 30);
      const at = (offset: number) => {
        const d = new Date(2027, 0, 10 + offset);
        return (
          String(d.getFullYear()) +
          "-" +
          String(d.getMonth() + 1).padStart(2, "0") +
          "-" +
          String(d.getDate()).padStart(2, "0")
        );
      };
      const source = data({
        viewings: [
          viewing("yesterday", "u1", at(-1), "23:59"),
          viewing("today", "u1", at(0), "00:10"),
          viewing("last", "u2", at(days), "23:59"),
          viewing("after", "u3", at(days + 1), "00:00"),
        ],
      });
      expect(buildAgenda(source, start, days).entries.map((e) => e.key)).toEqual([
        "viewing:today",
        "viewing:last",
      ]);
    },
  );

  it("uses local calendar days across spring and autumn daylight saving changes", () => {
    const spring = new Date(2027, 2, 28, 0, 15);
    const autumn = new Date(2027, 9, 31, 23, 45);
    expect(localDay(spring)).toBe("2027-03-28");
    expect(localDay(spring, 1)).toBe("2027-03-29");
    expect(localDay(spring, 7)).toBe("2027-04-04");
    expect(localDay(autumn)).toBe("2027-10-31");
    expect(localDay(autumn, 7)).toBe("2027-11-07");

    const source = data({
      viewings: [
        viewing("a", "u1", "2027-03-28", "01:30"),
        viewing("b", "u1", "2027-03-28", "03:30"),
        viewing("c", "u3", "2027-03-31"),
        viewing("d", "u3", "2027-04-01"),
      ],
    });
    const before = new Date(2027, 2, 24, 23, 30);
    expect(buildAgenda(source, before, 7).entries.map((e) => e.key)).toEqual([
      "viewing:a",
      "viewing:b",
      "viewing:c",
    ]);
  });

  it("orders dates across properties and includes only finalised tenancies", () => {
    const source = data({
      viewings: [
        viewing("late", "u1", "2027-03-27", "15:00"),
        viewing("early", "u3", "2027-03-27", "09:00"),
        viewing("tomorrow", "u2", "2027-03-26", "18:00"),
        viewing("past", "u1", "2027-03-24"),
      ],
      tenancies: [
        tenancy("open", "u1", "2027-03-27", ""),
        tenancy("ending", "u3", "2026-01-01", "2027-03-28"),
        tenancy("draft", "u2", "2027-03-25", "2027-03-29", "draft"),
      ],
    });
    const copy = structuredClone(source);
    const entries = buildAgenda(source, now, 30).entries;
    expect(entries.map((e) => e.key)).toEqual([
      "viewing:tomorrow",
      "tenancyStart:open",
      "viewing:early",
      "viewing:late",
      "tenancyEnd:ending",
    ]);
    expect(entries.map((e) => e.propertyName + ", " + e.unitName)).toEqual([
      "Linden House, Flat 2",
      "Linden House, Flat 1",
      "Oak House, Flat 3",
      "Linden House, Flat 1",
      "Oak House, Flat 3",
    ]);
    expect(source).toEqual(copy);
  });

  it("groups new enquiries by unit and shows both languages", () => {
    const source = data({
      viewings: [viewing("v", "u1", "2027-03-26", "09:30")],
      enquiries: [
        enquiry("e1", "u1"),
        enquiry("e2", "u1"),
        enquiry("e3", "u3"),
        enquiry("e4", "u2", "closed"),
        enquiry("e5", "u2", "viewingScheduled"),
      ],
    });
    expect(buildAgenda(source, now, 30).enquiries.map((g) => [g.unitId, g.count])).toEqual([
      ["u1", 2],
      ["u3", 1],
    ]);
    const open = vi.fn();
    render(<AgendaPanel data={source} onOpenUnit={open} />);
    const panel = within(screen.getByRole("region", { name: "Upcoming dates" }));
    expect(panel.getByText("26/03/2027, 09:30")).toBeInTheDocument();
    expect(panel.getByText("2 new enquiries")).toBeInTheDocument();
    expect(panel.getByText("1 new enquiry")).toBeInTheDocument();
    fireEvent.click(panel.getByRole("link", { name: "Oak House, Flat 3" }));
    expect(open).toHaveBeenCalledWith("u3");

    cleanup();
    render(
      <I18nContext.Provider value={createI18n("de")}>
        <AgendaPanel data={source} onOpenUnit={open} />
      </I18nContext.Provider>,
    );
    expect(screen.getByRole("region", { name: "Anstehende Termine" })).toBeInTheDocument();
    expect(screen.getByText("26.03.2027, 09:30")).toBeInTheDocument();
  });

  it("switches periods above the properties and opens a unit without saving", async () => {
    const source = data({
      viewings: [
        viewing("soon", "u1", "2027-03-26"),
        viewing("month", "u2", "2027-04-10"),
        viewing("later", "u3", "2027-05-10"),
      ],
      enquiries: [enquiry("e", "u3")],
    });
    const load = vi.fn(() => Promise.resolve(source));
    const writes = vi.fn(() => Promise.reject(new Error("unexpected write")));
    const repository = {
      ...landlordRepository,
      load,
      saveProperty: writes,
      saveUnit: writes,
      saveViewing: writes,
      saveTenancy: writes,
      saveEnquiry: writes,
    } as LandlordRepository;

    render(<LandlordApp repository={repository} />);
    const section = await screen.findByRole("region", { name: "Upcoming dates" });
    const panel = within(section);
    const property = await screen.findByRole("heading", { name: "Linden House" });
    expect(
      section.compareDocumentPosition(property) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const period = panel.getByLabelText("Show dates for");
    expect(period).toHaveValue("30");
    expect(panel.getByRole("link", { name: "Linden House, Flat 2" })).toBeInTheDocument();
    fireEvent.change(period, { target: { value: "7" } });
    expect(panel.queryByRole("link", { name: "Linden House, Flat 2" })).toBeNull();
    expect(within(section.querySelector("ol") as HTMLElement).getAllByRole("link")).toHaveLength(1);
    fireEvent.change(period, { target: { value: "90" } });
    expect(within(section.querySelector("ol") as HTMLElement).getAllByRole("link")).toHaveLength(3);

    fireEvent.click(
      within(section.querySelector("ol") as HTMLElement).getByRole("link", {
        name: "Oak House, Flat 3",
      }),
    );
    await waitFor(() => expect(new URLSearchParams(window.location.search).get("unit")).toBe("u3"));
    expect(screen.queryByRole("region", { name: "Upcoming dates" })).toBeNull();
    expect(writes).not.toHaveBeenCalled();
  });

  it("says briefly when there is nothing to show", () => {
    render(<AgendaPanel data={data()} onOpenUnit={() => {}} />);
    expect(screen.getByText("No upcoming dates or new enquiries.")).toBeInTheDocument();
    cleanup();
    render(<AgendaPanel data={data({ enquiries: [enquiry("e", "u1")] })} onOpenUnit={() => {}} />);
    expect(screen.getByText("No upcoming dates in this period.")).toBeInTheDocument();
    expect(screen.getByText("1 new enquiry")).toBeInTheDocument();
  });
});
