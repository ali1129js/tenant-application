import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { App } from "../App";
import { photonUrl, parsePhotonResponse } from "../lib/photon";
import { COMPLETE } from "./fixtures";

type User = ReturnType<typeof userEvent.setup>;

function feature(properties: Record<string, string>) {
  return { type: "Feature", properties: { countrycode: "DE", ...properties }, geometry: {} };
}

const ALEX = {
  type: "FeatureCollection",
  features: [
    feature({
      type: "house",
      street: "Alexanderplatz",
      housenumber: "1",
      postcode: "10178",
      city: "Berlin",
    }),
    feature({ type: "street", name: "Alexanderstraße", postcode: "10178", city: "Berlin" }),
    feature({
      type: "house",
      street: "Alexanderplatz",
      housenumber: "7",
      postcode: "10178",
      city: "Berlin",
    }),
    // A station carries its own name, not a home address.
    feature({ type: "house", osm_value: "station", name: "Bahnhof Alexanderplatz" }),
    feature({ street: "Alexanderufer", postcode: "10117", city: "Berlin" }),
    feature({ street: "Alexanderweg", city: "Potsdam" }),
    feature({ street: "Alexanderdamm", city: "Köln" }),
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(() => Promise.resolve(jsonResponse(ALEX)));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const street = () => screen.getByLabelText("Straße");
const optIn = () => screen.getByRole("checkbox", { name: "Adressvorschläge aktivieren" });
const listbox = () => screen.getByRole("listbox", { hidden: true });
const options = () => within(listbox()).queryAllByRole("option", { hidden: true });
const liveText = () =>
  document.getElementById("field-street")?.parentElement?.querySelector('[role="status"]')
    ?.textContent ?? "";

async function enable(user: User) {
  await user.click(optIn());
}

async function typeStreet(user: User, text: string) {
  await user.type(street(), text);
}

async function waitForOptions(count: number) {
  await waitFor(() => expect(options()).toHaveLength(count));
}

describe("address fields on step 1", () => {
  it("adds street, house number, postal code and city, and keeps suggestions off by default", () => {
    render(<App />);
    for (const label of ["Straße", "Hausnummer", "Postleitzahl", "Ort"]) {
      expect(screen.getByLabelText(label)).toHaveValue("");
    }
    expect(screen.getByRole("group", { name: "Wohnadresse" })).toBeVisible();
    expect(optIn()).not.toBeChecked();
    expect(screen.getByText(/© OpenStreetMap-Mitwirkende/)).toBeVisible();
    expect(screen.getByText(/Fair-Use/)).toBeVisible();
  });

  it("never calls Photon while suggestions are off, and typed addresses work", async () => {
    const user = userEvent.setup();
    render(<App />);
    await typeStreet(user, "Alexanderplatz");
    await user.type(screen.getByLabelText("Hausnummer"), "1");
    await user.type(screen.getByLabelText("Postleitzahl"), "10178");
    await user.type(screen.getByLabelText("Ort"), "Berlin");
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(street()).toHaveValue("Alexanderplatz");
    expect(options()).toHaveLength(0);
  });

  it("shows the address errors in the APF-04 style after Next", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(screen.getByLabelText("Postleitzahl"), "123");
    await user.type(screen.getByLabelText("Hausnummer"), "a1");
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    expect(screen.getByRole("link", { name: "Bitte geben Sie Ihre Straße ein." })).toHaveAttribute(
      "href",
      "#field-street",
    );
    expect(street()).toHaveAttribute("aria-invalid", "true");
    expect(
      screen.getByText(
        "Bitte geben Sie eine gültige Hausnummer ein, zum Beispiel 12, 12a oder 3-5.",
        { selector: "p.field-error" },
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        "Bitte geben Sie eine Postleitzahl mit fünf Ziffern ein, zum Beispiel 10115.",
        {
          selector: "p.field-error",
        },
      ),
    ).toBeVisible();
  });
});

describe("Photon request", () => {
  it("builds a URL with only q, limit and lang", () => {
    const url = new URL(photonUrl("Alexanderplatz 1", "de"));
    expect(url.origin + url.pathname).toBe("https://photon.komoot.io/api/");
    expect([...url.searchParams.keys()].sort()).toEqual(["lang", "limit", "q"]);
    expect(url.searchParams.get("limit")).toBe("5");
    expect(url.searchParams.get("lang")).toBe("de");
  });

  it("turns the answer into at most 5 suggestions and survives an odd shape", () => {
    const parsed = parsePhotonResponse(ALEX);
    expect(parsed.length).toBeLessThanOrEqual(5);
    expect(parsed[0]).toMatchObject({
      label: "Alexanderplatz 1, 10178 Berlin",
      parts: {
        street: "Alexanderplatz",
        houseNumber: "1",
        postalCode: "10178",
        city: "Berlin",
      },
    });
    // The station has no street of its own, so its name is not offered as a street.
    expect(parsed.map((s) => s.parts.street)).not.toContain("Bahnhof Alexanderplatz");
    expect(parsePhotonResponse({ nope: true })).toEqual([]);
    expect(parsePhotonResponse(null)).toEqual([]);
  });

  it("waits for 3 characters and about 400 ms, then sends only the typed text and language", async () => {
    const user = userEvent.setup();
    render(<App />);
    await enable(user);
    await typeStreet(user, "Al");
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(fetchMock).not.toHaveBeenCalled();
    await typeStreet(user, "e");
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(fetchMock).not.toHaveBeenCalled();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://photon.komoot.io/api/");
    expect([...parsed.searchParams.keys()].sort()).toEqual(["lang", "limit", "q"]);
    expect(parsed.searchParams.get("q")).toBe("Ale");
    expect(parsed.searchParams.get("lang")).toBe("de");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("asks in English when the page is English", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "English" }));
    await user.click(screen.getByRole("checkbox", { name: "Enable address suggestions" }));
    await user.type(screen.getByLabelText("Street"), "Alex");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const url = new URL((fetchMock.mock.calls[0] as [string])[0]);
    expect(url.searchParams.get("lang")).toBe("en");
  });

  it("cancels the earlier request with AbortController when typing continues", async () => {
    const signals: AbortSignal[] = [];
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      signals.push(init.signal as AbortSignal);
      return new Promise(() => undefined);
    });
    const user = userEvent.setup();
    render(<App />);
    await enable(user);
    await typeStreet(user, "Ale");
    await waitFor(() => expect(signals).toHaveLength(1));
    await typeStreet(user, "x");
    await waitFor(() => expect(signals).toHaveLength(2));
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);
  });

  it("ignores a slow answer that arrives after a newer one", async () => {
    const resolvers: ((response: Response) => void)[] = [];
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const user = userEvent.setup();
    render(<App />);
    await enable(user);
    await typeStreet(user, "Ale");
    await waitFor(() => expect(resolvers).toHaveLength(1));
    await typeStreet(user, "xander");
    await waitFor(() => expect(resolvers).toHaveLength(2));
    await act(async () => {
      resolvers[1]?.(
        jsonResponse({
          features: [feature({ type: "street", name: "Alexanderstraße", city: "Berlin" })],
        }),
      );
    });
    await waitForOptions(1);
    await act(async () => {
      resolvers[0]?.(jsonResponse(ALEX));
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(options().map((o) => o.textContent)).toEqual(["Alexanderstraße, Berlin"]);
  });
});

describe("combobox behaviour", () => {
  async function openList(user: User) {
    render(<App />);
    await enable(user);
    await typeStreet(user, "Alexander");
    await waitFor(() => expect(options().length).toBeGreaterThan(0));
  }

  it("has the ARIA 1.2 combobox attributes", async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = street();
    expect(input).toHaveAttribute("role", "combobox");
    expect(input).toHaveAttribute("aria-autocomplete", "list");
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input.getAttribute("aria-controls")).toBe(listbox().id);
    expect(listbox()).toHaveAttribute("aria-label", "Adressvorschläge");
    await enable(user);
    await typeStreet(user, "Alexander");
    await waitFor(() => expect(input).toHaveAttribute("aria-expanded", "true"));
    expect(options().length).toBeLessThanOrEqual(5);
    const live = input.parentElement?.querySelector('[role="status"]');
    expect(live).toHaveAttribute("aria-live", "polite");
  });

  it("announces the number of results politely", async () => {
    const user = userEvent.setup();
    await openList(user);
    const count = options().length;
    expect(count).toBe(5);
    expect(liveText()).toBe("5 Adressvorschläge verfügbar.");
  });

  it("moves with the arrow keys, picks with Enter and keeps every field editable", async () => {
    const user = userEvent.setup();
    await openList(user);
    const input = street();
    expect(input).not.toHaveAttribute("aria-activedescendant");
    await user.keyboard("{ArrowDown}");
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[0]?.id);
    expect(options()[0]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowDown}");
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[1]?.id);
    await user.keyboard("{ArrowUp}");
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[0]?.id);
    await user.keyboard("{Enter}");
    expect(input).toHaveValue("Alexanderplatz");
    expect(screen.getByLabelText("Hausnummer")).toHaveValue("1");
    expect(screen.getByLabelText("Postleitzahl")).toHaveValue("10178");
    expect(screen.getByLabelText("Ort")).toHaveValue("Berlin");
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(window.location.search).toBe("?step=details");

    await user.clear(screen.getByLabelText("Hausnummer"));
    await user.type(screen.getByLabelText("Hausnummer"), "3");
    expect(screen.getByLabelText("Hausnummer")).toHaveValue("3");
    await user.clear(screen.getByLabelText("Ort"));
    await user.type(screen.getByLabelText("Ort"), "Potsdam");
    expect(screen.getByLabelText("Ort")).toHaveValue("Potsdam");
  });

  it("picks a suggestion with a click", async () => {
    const user = userEvent.setup();
    await openList(user);
    await user.click(options()[0] as HTMLElement);
    expect(street()).toHaveValue("Alexanderplatz");
    expect(screen.getByLabelText("Ort")).toHaveValue("Berlin");
  });

  it("closes with Escape and keeps the typed text", async () => {
    const user = userEvent.setup();
    await openList(user);
    await user.keyboard("{Escape}");
    expect(street()).toHaveAttribute("aria-expanded", "false");
    expect(street()).toHaveValue("Alexander");
  });

  it("leaves the field with Tab and closes the list", async () => {
    const user = userEvent.setup();
    await openList(user);
    await user.keyboard("{ArrowDown}");
    await user.tab();
    expect(street()).toHaveAttribute("aria-expanded", "false");
    expect(street()).toHaveValue("Alexander");
    expect(screen.getByLabelText("Hausnummer")).toHaveFocus();
  });

  it("lets Enter submit the step when no suggestion is highlighted", async () => {
    const user = userEvent.setup();
    await openList(user);
    await user.keyboard("{Enter}");
    expect(street()).toHaveValue("Alexander");
    expect(street()).toHaveAttribute("aria-expanded", "false");
  });
});

describe("manual entry still works", () => {
  it("says so and blocks nothing when there are no results", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ features: [] })));
    const user = userEvent.setup();
    render(<App />);
    await enable(user);
    await typeStreet(user, "Nirgendwo");
    await waitFor(() => expect(liveText()).toMatch(/Keine Adressvorschläge/));
    expect(street()).toHaveAttribute("aria-expanded", "false");
    expect(street()).not.toHaveAttribute("aria-invalid");
  });

  it("says so and blocks nothing when the service fails", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({}, 503)));
    const user = userEvent.setup();
    render(<App />);
    await enable(user);
    await typeStreet(user, "Alexander");
    await waitFor(() => expect(liveText()).toMatch(/nicht verfügbar/));
    await user.type(screen.getByLabelText("Hausnummer"), "1");
    await user.type(screen.getByLabelText("Postleitzahl"), "10178");
    await user.type(screen.getByLabelText("Ort"), "Berlin");
    expect(street()).toHaveValue("Alexander");
    expect(screen.queryByRole("region", { name: /korrigieren/ })).toBeNull();
  });

  it("says so when the network throws", async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError("Failed to fetch")));
    const user = userEvent.setup();
    render(<App />);
    await enable(user);
    await typeStreet(user, "Alexander");
    await waitFor(() => expect(liveText()).toMatch(/nicht verfügbar/));
    expect(street()).toHaveValue("Alexander");
  });

  it("ignores the list: the typed street is kept and the step can be finished by hand", async () => {
    const user = userEvent.setup();
    render(<App />);
    await enable(user);
    for (const [label, value] of [
      ["Vorname", "Erika"],
      ["Nachname", "Mustermann"],
      ["E-Mail-Adresse", "erika@example.com"],
      ["Telefonnummer", "+49 30 1234567"],
    ] as const) {
      await user.type(screen.getByLabelText(label), value);
    }
    await typeStreet(user, "Alexanderplatz");
    await waitFor(() => expect(options().length).toBeGreaterThan(0));
    await user.type(screen.getByLabelText("Hausnummer"), "1");
    await user.type(screen.getByLabelText("Postleitzahl"), "10178");
    await user.type(screen.getByLabelText("Ort"), "Berlin");
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    expect(window.location.search).toBe("?step=income");
  });
});

describe("review, draft and axe", () => {
  it("shows the address in the review with the Edit button of step 1", () => {
    window.history.replaceState(null, "", "/?step=review");
    render(<App initialDraft={COMPLETE} />);
    const details = screen.getByRole("region", { name: "Persönliche Angaben" });
    expect(within(details).getByText("Beispielstraße")).toBeVisible();
    expect(within(details).getByText("10115")).toBeVisible();
    expect(
      within(details).getByRole("button", { name: "Persönliche Angaben bearbeiten" }),
    ).toBeVisible();
  });

  it("has no serious or critical axe violations with the list open", async () => {
    const user = userEvent.setup();
    render(<App />);
    await enable(user);
    await typeStreet(user, "Alexander");
    await waitFor(() => expect(options().length).toBeGreaterThan(0));
    const results = await axe.run(document.body, {
      rules: { "color-contrast": { enabled: false } },
    });
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => v.id)).toEqual([]);
  });
});
