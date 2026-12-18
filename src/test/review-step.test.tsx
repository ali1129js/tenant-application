import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { ReviewStep } from "../components/ReviewStep";
import { EMPTY_DRAFT } from "../form/application";
import { REFERENCE_PATTERN, makeDemoReference } from "../form/reference";
import { I18nProvider } from "../i18n/I18nContext";
import { COMPLETE, DETAILS_ONLY } from "./fixtures";

function openAt(search: string) {
  window.history.replaceState(null, "", `/${search}`);
}

function params() {
  return new URLSearchParams(window.location.search);
}

function heading() {
  return screen.getByRole("heading", { level: 2 });
}

function openReview() {
  openAt("?step=review");
  return render(<App initialDraft={COMPLETE} />);
}

describe("Step 3: review", () => {
  it("lists the answers in two definition lists, one per step", () => {
    openReview();
    expect(heading()).toHaveTextContent("Schritt 3 von 3: Überprüfung");
    const details = screen.getByRole("region", { name: "Persönliche Angaben" });
    const income = screen.getByRole("region", { name: "Einkommen" });
    expect(details.querySelectorAll("dl")).toHaveLength(1);
    expect(income.querySelectorAll("dl")).toHaveLength(1);
    const terms = [...details.querySelectorAll("dt")].map((el) => el.textContent);
    const values = [...details.querySelectorAll("dd")].map((el) => el.textContent);
    expect(terms).toEqual([
      "Vorname",
      "Nachname",
      "E-Mail-Adresse",
      "Telefonnummer",
      "Straße",
      "Hausnummer",
      "Postleitzahl",
      "Ort",
    ]);
    expect(values).toEqual([
      "Erika",
      "Mustermann",
      "erika@example.com",
      "+49 30 1234567",
      "Beispielstraße",
      "12a",
      "10115",
      "Berlin",
    ]);
    expect(income.querySelector("dt")).toHaveTextContent(
      "Monatliches Nettoeinkommen des Haushalts",
    );
    expect(income.querySelector("dd")).toHaveTextContent("2.500 € bis unter 3.500 €");
  });

  it("gives each Edit button a name that says what it edits, in both languages", async () => {
    const user = userEvent.setup();
    openReview();
    expect(screen.getByRole("button", { name: "Persönliche Angaben bearbeiten" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Einkommen bearbeiten" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByRole("button", { name: "Edit personal details" })).toHaveTextContent("Edit");
    expect(screen.getByRole("button", { name: "Edit income" })).toHaveTextContent("Edit");
    expect(screen.getByRole("region", { name: "Income" }).querySelector("dd")).toHaveTextContent(
      "€2,500 to under €3,500",
    );
  });
});

describe("editing from the review", () => {
  it("opens the step with ?edit=1, saves a change and returns to the review", async () => {
    const user = userEvent.setup();
    openReview();
    await user.click(screen.getByRole("button", { name: "Persönliche Angaben bearbeiten" }));
    expect(params().get("step")).toBe("details");
    expect(params().get("edit")).toBe("1");
    expect(heading()).toHaveTextContent("Bearbeiten: Persönliche Angaben");
    expect(heading()).toHaveFocus();
    expect(screen.queryByRole("navigation", { name: "Schritte des Formulars" })).toBeNull();

    const first = screen.getByLabelText(/Vorname/);
    await user.clear(first);
    await user.type(first, "Max");
    await user.click(screen.getByRole("button", { name: "Speichern" }));

    expect(params().get("step")).toBe("review");
    expect(params().has("edit")).toBe(false);
    expect(heading()).toHaveTextContent("Schritt 3 von 3");
    expect(heading()).toHaveFocus();
    const values = [
      ...screen.getByRole("region", { name: "Persönliche Angaben" }).querySelectorAll("dd"),
    ].map((el) => el.textContent);
    expect(values[0]).toBe("Max");
  });

  it("saves a new income bracket from its own edit screen", async () => {
    const user = userEvent.setup();
    openReview();
    await user.click(screen.getByRole("button", { name: "Einkommen bearbeiten" }));
    expect(params().get("step")).toBe("income");
    expect(params().get("edit")).toBe("1");
    expect(screen.getByLabelText("2.500 € bis unter 3.500 €")).toBeChecked();
    await user.click(screen.getByLabelText("5.000 € und mehr"));
    await user.click(screen.getByRole("button", { name: "Speichern" }));
    expect(screen.getByRole("region", { name: "Einkommen" }).querySelector("dd")).toHaveTextContent(
      "5.000 € und mehr",
    );
  });

  it("Cancel returns to the review and leaves the draft as it was", async () => {
    const user = userEvent.setup();
    openReview();
    await user.click(screen.getByRole("button", { name: "Persönliche Angaben bearbeiten" }));
    const last = screen.getByLabelText(/Nachname/);
    await user.clear(last);
    await user.type(last, "Changed");
    await user.click(screen.getByRole("button", { name: "Abbrechen" }));

    expect(params().get("step")).toBe("review");
    expect(params().has("edit")).toBe(false);
    const values = [
      ...screen.getByRole("region", { name: "Persönliche Angaben" }).querySelectorAll("dd"),
    ].map((el) => el.textContent);
    expect(values[1]).toBe("Mustermann");

    // Opening the edit again starts from the saved answers, not from the cancelled text.
    await user.click(screen.getByRole("button", { name: "Persönliche Angaben bearbeiten" }));
    expect(screen.getByLabelText(/Nachname/)).toHaveValue("Mustermann");
  });

  it("will not save an invalid change: it shows the error and stays in the edit", async () => {
    const user = userEvent.setup();
    openReview();
    await user.click(screen.getByRole("button", { name: "Persönliche Angaben bearbeiten" }));
    await user.clear(screen.getByLabelText(/E-Mail-Adresse/));
    await user.type(screen.getByLabelText(/E-Mail-Adresse/), "abc");
    await user.click(screen.getByRole("button", { name: "Speichern" }));
    expect(heading()).toHaveTextContent("Bearbeiten");
    expect(params().get("edit")).toBe("1");
    expect(screen.getByLabelText(/E-Mail-Adresse/)).toBeInvalid();
    expect(
      screen.getAllByText(/Bitte geben Sie eine gültige E-Mail-Adresse ein/).length,
    ).toBeGreaterThan(0);
  });

  it("does not keep unsaved typing when the visitor leaves with the back button", async () => {
    const user = userEvent.setup();
    openReview();
    await user.click(screen.getByRole("button", { name: "Persönliche Angaben bearbeiten" }));
    const first = screen.getByLabelText(/Vorname/);
    await user.clear(first);
    await user.type(first, "Unsaved");
    act(() => window.history.back());
    await waitFor(() => expect(heading()).toHaveTextContent("Schritt 3 von 3"));
    expect(screen.getByRole("region", { name: "Persönliche Angaben" })).toHaveTextContent("Erika");
  });

  it("ignores ?edit=1 on the review, and before both steps are valid", () => {
    openAt("?step=review&edit=1");
    const first = render(<App initialDraft={COMPLETE} />);
    expect(heading()).toHaveTextContent("Schritt 3 von 3");
    expect(params().has("edit")).toBe(false);
    first.unmount();

    openAt("?step=details&edit=1");
    render(<App initialDraft={DETAILS_ONLY} />);
    expect(heading()).toHaveTextContent("Schritt 1 von 3");
    expect(params().has("edit")).toBe(false);
  });

  it("opens an edit straight from a typed address when the draft is complete", () => {
    openAt("?step=income&edit=1");
    render(<App initialDraft={COMPLETE} />);
    expect(heading()).toHaveTextContent("Bearbeiten: Einkommen");
    expect(params().get("edit")).toBe("1");
  });
});

describe("sending the demo application", () => {
  it("shows the local confirmation and a made-up reference, and sends nothing", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    openReview();
    const send = screen.getByRole("button", { name: "Demo-Antrag senden" });
    expect(send).toBeEnabled();
    await user.click(send);

    const confirmation = screen.getByRole("status");
    expect(confirmation).toHaveTextContent("Demo: Ihr Antrag wurde nirgendwohin gesendet.");
    expect(confirmation.querySelector("strong")?.textContent).toMatch(REFERENCE_PATTERN);
    expect(confirmation).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Demo-Antrag senden" })).toBeNull();
    expect(screen.queryByRole("button", { name: /bearbeiten/ })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("says the same in English", async () => {
    const user = userEvent.setup();
    openReview();
    await user.click(screen.getByRole("button", { name: "English" }));
    await user.click(screen.getByRole("button", { name: "Send demo application" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Demo: your application was not sent anywhere.",
    );
  });

  it("disables the send button, and explains why, when a step is not valid", () => {
    const onSubmit = vi.fn();
    render(
      <I18nProvider lang="en">
        <ReviewStep
          draft={EMPTY_DRAFT}
          onEdit={vi.fn()}
          onBack={vi.fn()}
          onSubmit={onSubmit}
          onStartNew={vi.fn()}
        />
      </I18nProvider>,
    );
    const send = screen.getByRole("button", { name: "Send demo application" });
    expect(send).toBeDisabled();
    expect(send).toHaveAccessibleDescription(/Both earlier steps must be complete/);
    expect(within(document.body).getByText(/Both earlier steps/)).toBeVisible();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("enables the send button when both steps are valid and calls onSubmit once", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <I18nProvider lang="en">
        <ReviewStep
          draft={COMPLETE}
          onEdit={vi.fn()}
          onBack={vi.fn()}
          onSubmit={onSubmit}
          onStartNew={vi.fn()}
        />
      </I18nProvider>,
    );
    await user.click(screen.getByRole("button", { name: "Send demo application" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe("makeDemoReference", () => {
  it("builds DEMO- plus six easy-to-read characters", () => {
    expect(makeDemoReference(() => 0)).toBe("DEMO-AAAAAA");
    expect(makeDemoReference(() => 0.999999)).toBe("DEMO-999999");
    const sequence = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6];
    let i = 0;
    expect(makeDemoReference(() => sequence[i++] ?? 0)).toMatch(REFERENCE_PATTERN);
  });

  it("never uses look-alike characters", () => {
    for (let n = 0; n < 200; n += 1) {
      const code = makeDemoReference().slice("DEMO-".length);
      expect(code).toMatch(/^[A-Z2-9]{6}$/);
      expect(code).not.toMatch(/[01OIL]/);
    }
  });
});
