import { LANDLORD_SCHEMA_VERSION } from "../landlord/schema";
import { IDBFactory, IDBObjectStore as FakeObjectStore } from "fake-indexeddb";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { LANDLORD_DB_NAME, landlordRepository } from "../landlord/db";
import type { UnitInput } from "../landlord/schema";
import { DRAFT_KEY, loadDraft } from "../lib/draft-storage";
import { LANG_KEY } from "../i18n/lang";

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  localStorage.setItem(LANG_KEY, JSON.stringify("en"));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const fill = (scope: HTMLElement, label: string, value: string) =>
  fireEvent.change(within(scope).getByLabelText(label), { target: { value } });

async function openLandlord() {
  window.history.replaceState(null, "", "/tenant-application/?view=landlord");
  const view = render(<App />);
  await screen.findByRole("button", { name: "Add property" });
  return view;
}

const property = (name = "Example House") => screen.getByRole("region", { name });

async function createProperty(name = "Example House") {
  fireEvent.click(screen.getByRole("button", { name: "Add property" }));
  const form = screen.getByRole("form", { name: "Add property" });
  fill(form, "Property name", name);
  fill(form, "Street address", "Beispielstraße");
  fill(form, "House number", "1");
  fill(form, "Postal code", "01067");
  fill(form, "City", "Dresden");
  fireEvent.click(within(form).getByRole("button", { name: "Save" }));
  await screen.findByRole("region", { name });
}

async function addUnit(
  name: string,
  options: { type?: string; roomOf?: string; owner?: boolean; use?: string } = {},
) {
  const region = property();
  fireEvent.click(
    options.roomOf
      ? within(region).getByRole("button", { name: `Add room to ${options.roomOf}` })
      : within(region).getByRole("button", { name: "Add unit" }),
  );
  const form = within(region).getByRole("form");
  fill(form, "Unit name", name);
  if (options.type) fill(form, "Type", options.type);
  if (options.use) fill(form, "Use", options.use);
  fill(form, "Floor", "2");
  fill(form, "Area (m²)", "24,5");
  if (options.owner) fireEvent.click(within(form).getByLabelText("Owner-occupied"));
  fireEvent.click(within(form).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(within(property()).queryByRole("form")).toBeNull());
}

const unit = (
  id: string,
  type: UnitInput["type"] = "apartment",
  parentId: string | null = null,
): UnitInput => ({
  id,
  name: id,
  type,
  use: "residential",
  floor: "1",
  area: 20,
  ownerOccupied: false,
  parentId,
});

async function seedProperty() {
  await landlordRepository.saveProperty({
    id: "p1",
    name: "Example House",
    street: "Beispielstraße",
    houseNumber: "1",
    postalCode: "10115",
    city: "Berlin",
  });
}

describe("landlord area (APF-17)", () => {
  it("creates and edits a property, adds more than four units and records owner-occupied areas", async () => {
    await openLandlord();
    expect(
      screen.getByText("Your landlord data is stored only in this browser."),
    ).toBeInTheDocument();
    await createProperty();
    expect(screen.queryByRole("button", { name: "Load example house" })).toBeNull();

    await addUnit("First flat");
    await addUnit("Second flat");
    await addUnit("Garage", { type: "parking", use: "non-residential" });
    await addUnit("Storage", { type: "basement", use: "non-residential" });
    await addUnit("Family floor", { type: "other", owner: true });

    const region = property();
    const list = within(region).getByRole("list", { name: "Units of Example House" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);
    expect(within(region).getByText("Family floor").parentElement).toHaveTextContent(
      "Owner-occupied",
    );
    expect(
      within(region).getByText(/Parking space · Non-residential · 2 · 24.5 m²/),
    ).toBeInTheDocument();

    fireEvent.click(within(region).getByRole("button", { name: "Edit Example House" }));
    const form = screen.getByRole("form", { name: "Edit property" });
    fill(form, "Property name", "Renamed House");
    fill(form, "Street address", "Musterweg");
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    const renamed = await screen.findByRole("region", { name: "Renamed House" });
    expect(renamed).toHaveTextContent("Musterweg 1, 01067 Dresden");
    expect((await landlordRepository.load()).properties[0]!.units).toHaveLength(5);
  });

  it("adds rooms to two apartments, indents them and keeps everything after a reload", async () => {
    const first = await openLandlord();
    await createProperty();
    await addUnit("Upper flat");
    await addUnit("Lower flat");
    await addUnit("Upper room 1", { roomOf: "Upper flat" });
    await addUnit("Upper room 2", { roomOf: "Upper flat" });
    await addUnit("Lower room 1", { roomOf: "Lower flat" });
    first.unmount();

    await openLandlord();
    const upper = screen.getByRole("list", { name: "Rooms in Upper flat" });
    const lower = screen.getByRole("list", { name: "Rooms in Lower flat" });
    expect(upper).toHaveClass("landlord-rooms");
    expect(
      within(upper)
        .getAllByRole("listitem")
        .map((li) => li.querySelector("strong")?.textContent),
    ).toEqual(["Upper room 1", "Upper room 2"]);
    expect(lower).toHaveTextContent("Lower room 1");
    expect(lower).not.toHaveTextContent("Upper room");

    const data = await landlordRepository.load();
    expect(data.version).toBe(LANDLORD_SCHEMA_VERSION);
    const units = data.properties[0]!.units;
    expect(units.find((u) => u.name === "Upper room 1")?.parentId).toBe(
      units.find((u) => u.name === "Upper flat")?.id,
    );
  });

  it("rejects invalid parent links and leaves saved data unchanged", async () => {
    await seedProperty();
    const repo = landlordRepository;
    await repo.saveUnit("p1", unit("flat"));
    await repo.saveUnit("p1", unit("room-1", "room", "flat"));

    const invalid = [
      unit("missing", "room", "does-not-exist"),
      unit("nested", "room", "room-1"),
      unit("self", "room", "self"),
      unit("parking", "parking", "flat"),
      unit("flat", "room", null),
      unit("flat", "basement", null),
    ];
    for (const candidate of invalid) {
      await expect(repo.saveUnit("p1", candidate)).rejects.toThrow();
    }
    await repo.saveProperty({
      id: "p2",
      name: "Other",
      street: "A",
      houseNumber: "2",
      postalCode: "10115",
      city: "Berlin",
    });
    await expect(repo.saveUnit("p2", unit("cross", "room", "flat"))).rejects.toThrow();

    const data = await repo.load();
    expect(data.properties[0]!.units.map((u) => u.id)).toEqual(["flat", "room-1"]);
    expect(data.properties[1]!.units).toEqual([]);
  });

  it("loads the fictional example only into an empty landlord area", async () => {
    await openLandlord();
    fireEvent.click(screen.getByRole("button", { name: "Load example house" }));
    const region = await screen.findByRole("region", { name: "Demo Wohnen GmbH" });
    expect(within(region).getAllByText("Owner-occupied")).toHaveLength(2);
    expect(
      within(screen.getByRole("list", { name: "Rooms in Attic apartment" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(2);
    expect(
      within(screen.getByRole("list", { name: "Rooms in Basement apartment" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(2);
    const before = await landlordRepository.load();
    await expect(landlordRepository.loadExample(before)).rejects.toThrow();
    expect(await landlordRepository.load()).toEqual(before);
  });

  it("keeps form entries and shows an alert when a write fails", async () => {
    await openLandlord();
    await createProperty();
    fireEvent.click(within(property()).getByRole("button", { name: "Add unit" }));
    const form = within(property()).getByRole("form");
    fill(form, "Unit name", "Unsaved flat");
    fill(form, "Area (m²)", "30");

    const put = vi.spyOn(FakeObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("Full", "QuotaExceededError");
    });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The change was not saved.");
    expect(within(form).getByLabelText("Unit name")).toHaveValue("Unsaved flat");
    expect(within(form).getByLabelText("Area (m²)")).toHaveValue("30");
    put.mockRestore();

    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(property()).queryByRole("form")).toBeNull());
    expect(within(property()).getByText("Unsaved flat")).toBeInTheDocument();
  });

  it("does not offer to overwrite data when IndexedDB cannot be opened", async () => {
    vi.stubGlobal("indexedDB", undefined);
    window.history.replaceState(null, "", "/?view=landlord");
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The landlord data could not be loaded.",
    );
    expect(screen.queryByRole("button", { name: "Load example house" })).toBeNull();
  });

  it("refuses to overwrite landlord data from an unknown version", async () => {
    await seedProperty();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(LANDLORD_DB_NAME);
      request.onsuccess = () => resolve(request.result as unknown as IDBDatabase);
      request.onerror = () => reject(request.error ?? new Error("open failed"));
    });
    await new Promise<void>((resolve) => {
      const tx = db.transaction("workspace", "readwrite");
      tx.objectStore("workspace").put({ version: 99, properties: [] }, "current");
      tx.oncomplete = () => resolve();
    });
    await expect(landlordRepository.load()).rejects.toThrow();
    await expect(landlordRepository.saveUnit("p1", unit("flat"))).rejects.toThrow();
    const stored = await new Promise<unknown>((resolve) => {
      const tx = db.transaction("workspace", "readonly");
      const request = tx.objectStore("workspace").get("current");
      request.onsuccess = () => resolve(request.result as unknown);
    });
    db.close();
    expect(stored).toEqual({ version: 99, properties: [] });
  });

  it("navigates between the views and follows the back and forward buttons", async () => {
    render(<App />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Apply for a rental home" }),
    ).toBeVisible();

    fireEvent.click(screen.getByRole("link", { name: "Landlord area" }));
    expect(window.location.search).toBe("?view=landlord");
    expect(
      screen.getByRole("heading", { level: 1, name: "Properties and rental units" }),
    ).toBeVisible();
    expect(screen.queryByRole("heading", { level: 1, name: "Apply for a rental home" })).toBeNull();

    act(() => window.history.back());
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { level: 1, name: "Apply for a rental home" }),
      ).toBeVisible(),
    );
    act(() => window.history.forward());
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { level: 1, name: "Properties and rental units" }),
      ).toBeVisible(),
    );

    fireEvent.click(screen.getByRole("link", { name: "Back to the tenant application" }));
    expect(window.location.search).not.toContain("view=landlord");
    expect(
      screen.getByRole("heading", { level: 1, name: "Apply for a rental home" }),
    ).toBeVisible();
  });

  it("returns to the same tenant step and keeps entries typed just before switching", () => {
    window.history.replaceState(null, "", "/?step=details");
    render(<App />);
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Erika" } });
    fireEvent.click(screen.getByRole("link", { name: "Landlord area" }));
    expect(window.location.search).toBe("?view=landlord");
    fireEvent.click(screen.getByRole("link", { name: "Back to the tenant application" }));
    expect(new URLSearchParams(window.location.search).get("step")).toBe("details");
    expect(screen.getByLabelText("First name")).toHaveValue("Erika");
  });

  it.each([0, 1, 2])(
    "keeps an existing version %i tenant draft when the landlord area is used",
    async (version) => {
      const base = {
        firstName: "Erika",
        lastName: "Mustermann",
        email: "erika@example.com",
        phone: "+49 30 1234567",
      };
      const data =
        version === 0
          ? { ...base, income: "2500-to-3500" }
          : version === 1
            ? { ...base, incomeBracket: "2500-to-3500" }
            : {
                ...base,
                incomeBracket: "2500-to-3500",
                street: "Beispielstraße",
                houseNumber: "12a",
                postalCode: "10115",
                city: "Berlin",
              };
      const saved = JSON.stringify({ version, data, savedAt: "2026-12-01T10:00:00.000Z" });
      localStorage.setItem(DRAFT_KEY, saved);
      const before = loadDraft();

      render(<App />);
      fireEvent.click(screen.getByRole("link", { name: "Landlord area" }));
      fireEvent.click(await screen.findByRole("button", { name: "Load example house" }));
      await screen.findByRole("region", { name: "Demo Wohnen GmbH" });
      fireEvent.click(screen.getByRole("link", { name: "Back to the tenant application" }));

      expect(localStorage.getItem(DRAFT_KEY)).toBe(saved);
      expect(loadDraft()).toEqual(before);
      expect(before.status).toBe("restored");
      expect(screen.getByLabelText("First name")).toHaveValue("Erika");
    },
  );

  it("shows the landlord area in German", async () => {
    localStorage.setItem(LANG_KEY, JSON.stringify("de"));
    window.history.replaceState(null, "", "/?view=landlord");
    render(<App />);
    expect(await screen.findByRole("button", { name: "Beispielhaus laden" })).toBeInTheDocument();
    expect(
      screen.getByText("Ihre Vermieterdaten werden nur in diesem Browser gespeichert."),
    ).toBeInTheDocument();
  });
});
