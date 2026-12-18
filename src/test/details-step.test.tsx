import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { DETAILS_FIELDS } from "../form/details";
import { COMPLETE, VALID_ADDRESS, VALID_DETAILS } from "./fixtures";

const LABELS_DE = {
  firstName: "Vorname",
  lastName: "Nachname",
  email: "E-Mail-Adresse",
  phone: "Telefonnummer",
  street: "Straße",
  houseNumber: "Hausnummer",
  postalCode: "Postleitzahl",
  city: "Ort",
} as const;

const VALID_STEP_1 = { ...VALID_DETAILS, ...VALID_ADDRESS };

function input(name: keyof typeof LABELS_DE): HTMLInputElement {
  return screen.getByLabelText(LABELS_DE[name]);
}

function descriptionOf(el: HTMLElement): string {
  return (el.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
}

async function fillValid(user: ReturnType<typeof userEvent.setup>) {
  for (const field of DETAILS_FIELDS) await user.type(input(field), VALID_STEP_1[field]);
}

describe("Step 1: personal details", () => {
  it("gives every field a visible label, the right type and the right autocomplete", () => {
    render(<App />);
    const expected = {
      firstName: ["text", "given-name"],
      lastName: ["text", "family-name"],
      email: ["email", "email"],
      phone: ["tel", "tel"],
      street: ["text", "address-line1"],
      houseNumber: ["text", "off"],
      postalCode: ["text", "postal-code"],
      city: ["text", "address-level2"],
    } as const;
    for (const field of DETAILS_FIELDS) {
      const el = input(field);
      expect(el).toBeVisible();
      expect(el).toHaveAttribute("type", expected[field][0]);
      expect(el).toHaveAttribute("autocomplete", expected[field][1]);
      expect(el).toHaveAttribute("name", field);
      const label = document.querySelector(`label[for="${el.id}"]`);
      expect(label).toHaveTextContent(LABELS_DE[field]);
    }
    expect(screen.getByText("Alle Felder sind Pflichtfelder.")).toBeVisible();
  });

  it("shows no errors before the visitor tries to continue", () => {
    render(<App />);
    expect(screen.queryByText(/Bitte geben Sie Ihre/)).toBeNull();
    expect(screen.queryByRole("heading", { name: /korrigieren/ })).toBeNull();
    for (const field of DETAILS_FIELDS) expect(input(field)).not.toHaveAttribute("aria-invalid");
  });

  it("on a failed Next shows a summary of links, field errors, and focuses the first error", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Weiter" }));

    const summary = screen.getByRole("region", { name: "Bitte korrigieren Sie Ihre Angaben" });
    const links = within(summary).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual([
      "Bitte geben Sie Ihren Vornamen ein.",
      "Bitte geben Sie Ihren Nachnamen ein.",
      "Bitte geben Sie Ihre E-Mail-Adresse ein.",
      "Bitte geben Sie Ihre Telefonnummer ein.",
      "Bitte geben Sie Ihre Straße ein.",
      "Bitte geben Sie Ihre Hausnummer ein.",
      "Bitte geben Sie Ihre Postleitzahl ein.",
      "Bitte geben Sie Ihren Ort ein.",
    ]);
    DETAILS_FIELDS.forEach((field, i) => {
      expect(links[i]).toHaveAttribute("href", `#${input(field).id}`);
      expect(input(field)).toHaveAttribute("aria-invalid", "true");
    });
    expect(input("firstName")).toHaveFocus();
    expect(window.location.search).toBe("?step=details");
  });

  it("links each error to its field with aria-describedby", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(input("firstName"), VALID_DETAILS.firstName);
    await user.type(input("email"), "abc");
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    const email = input("email");
    const describedBy = (email.getAttribute("aria-describedby") ?? "").split(" ");
    expect(describedBy).toHaveLength(2);
    expect(descriptionOf(email)).toContain("Zum Beispiel name@example.com");
    expect(descriptionOf(email)).toContain(
      "Bitte geben Sie eine gültige E-Mail-Adresse ein, zum Beispiel name@example.com.",
    );
    const error = document.getElementById(describedBy[1] ?? "");
    expect(error).toHaveTextContent("Fehler:");
    // A valid field has no error to point at, and no aria-invalid.
    expect(input("firstName")).not.toHaveAttribute("aria-describedby");
    expect(input("firstName")).not.toHaveAttribute("aria-invalid");
    expect(input("lastName").getAttribute("aria-describedby")).toBe("field-lastName-error");
  });

  it("focuses the first field that has an error, not just the first field", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(input("firstName"), VALID_DETAILS.firstName);
    await user.type(input("lastName"), VALID_DETAILS.lastName);
    await user.type(input("email"), "no-at-sign");
    await user.type(input("phone"), VALID_DETAILS.phone);
    for (const field of ["street", "houseNumber", "postalCode", "city"] as const) {
      await user.type(input(field), VALID_ADDRESS[field]);
    }
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    expect(input("email")).toHaveFocus();
    expect(
      within(screen.getByRole("region", { name: /korrigieren/ })).getAllByRole("link"),
    ).toHaveLength(1);
  });

  it("moves focus to the field when a summary link is activated", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    await user.click(screen.getByRole("link", { name: "Bitte geben Sie Ihre Telefonnummer ein." }));
    expect(input("phone")).toHaveFocus();
  });

  it("shows an error after blur once a field was touched, and clears it when fixed", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(input("email"));
    await user.tab();
    expect(input("email")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Bitte geben Sie Ihre E-Mail-Adresse ein.")).toBeVisible();
    // The summary waits for Next, so the page does not jump while the visitor tabs through.
    expect(screen.queryByRole("region", { name: /korrigieren/ })).toBeNull();
    // Untouched fields stay quiet.
    expect(input("phone")).not.toHaveAttribute("aria-invalid");

    await user.type(input("email"), "erika@example.com");
    expect(input("email")).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText("Bitte geben Sie Ihre E-Mail-Adresse ein.")).toBeNull();
  });

  it("uses the APF-02 messages in English too", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "English" }));
    await user.type(screen.getByLabelText("Phone number"), "12");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByRole("link", {
        name: "Please enter a valid phone number, for example +49 30 1234567.",
      }),
    ).toBeVisible();
    expect(screen.getByLabelText("First name")).toHaveFocus();
    // Switching language swaps the messages in place.
    await user.click(screen.getByRole("button", { name: "Deutsch" }));
    expect(
      screen.getByText("Bitte geben Sie Ihren Vornamen ein.", { selector: "p" }),
    ).toBeVisible();
  });

  it("moves to step 2 when everything is valid, and keeps the values when coming back", async () => {
    const user = userEvent.setup();
    render(<App />);
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    expect(window.location.search).toBe("?step=income");
    expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Zurück" }));
    for (const field of DETAILS_FIELDS) expect(input(field)).toHaveValue(VALID_STEP_1[field]);
    expect(screen.queryByRole("region", { name: /korrigieren/ })).toBeNull();
  });

  it("starts with values from a draft", () => {
    render(<App initialDraft={COMPLETE} />);
    expect(input("lastName")).toHaveValue("Mustermann");
  });
});
