import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { INCOME_BRACKETS } from "../data/income-brackets";
import { STRINGS } from "../i18n/strings";
import { DETAILS_ONLY } from "./fixtures";

function openIncome() {
  window.history.replaceState(null, "", "/?step=income");
  return render(<App initialDraft={DETAILS_ONLY} />);
}

function group(name = "Monatliches Nettoeinkommen des Haushalts") {
  return screen.getByRole("radiogroup", { name });
}

describe("Step 2: income bracket", () => {
  it("is a fieldset with a legend and one radio per bracket from the data file", () => {
    openIncome();
    const fieldset = group();
    expect(fieldset.tagName).toBe("FIELDSET");
    expect(fieldset.querySelector("legend")).toHaveTextContent(
      "Monatliches Nettoeinkommen des Haushalts",
    );
    const radios = within(fieldset).getAllByRole("radio");
    expect(radios).toHaveLength(5);
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(
      INCOME_BRACKETS.map((b) => b.id),
    );
    expect(radios.map((r) => r.closest("label")?.textContent)).toEqual(
      INCOME_BRACKETS.map((b) => STRINGS.de[b.labelKey.de]),
    );
    expect(within(fieldset).getByLabelText("1.500 € bis unter 2.500 €")).toBeVisible();
    for (const radio of radios) expect(radio).not.toBeChecked();
  });

  it("renders the English legend and labels", async () => {
    const user = userEvent.setup();
    openIncome();
    await user.click(screen.getByRole("button", { name: "English" }));
    const fieldset = group("Monthly net household income");
    expect(within(fieldset).getByLabelText("€1,500 to under €2,500")).toBeVisible();
    expect(within(fieldset).getByLabelText("€5,000 and more")).toBeVisible();
  });

  it("selects one option at a time and moves with the arrow keys", async () => {
    const user = userEvent.setup();
    openIncome();
    const first = screen.getByLabelText("Unter 1.500 €");
    await user.click(first);
    expect(first).toBeChecked();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByLabelText("1.500 € bis unter 2.500 €")).toBeChecked();
    expect(first).not.toBeChecked();
    expect(screen.getByLabelText("1.500 € bis unter 2.500 €")).toHaveFocus();
  });

  it("shows no error before Next", () => {
    openIncome();
    expect(screen.queryByText(/Bitte wählen Sie/)).toBeNull();
    expect(group()).not.toHaveAttribute("aria-invalid");
    expect(group()).not.toHaveAttribute("aria-describedby");
  });

  it("without a choice, Next shows an error on the fieldset and focuses the first radio", async () => {
    const user = userEvent.setup();
    openIncome();
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    const fieldset = group();
    expect(fieldset).toHaveAttribute("aria-invalid", "true");
    const errorId = fieldset.getAttribute("aria-describedby") ?? "";
    expect(errorId).not.toBe("");
    expect(document.getElementById(errorId)).toHaveTextContent(
      "Bitte wählen Sie eine Einkommensstufe aus.",
    );
    expect(screen.getByLabelText("Unter 1.500 €")).toHaveFocus();
    expect(window.location.search).toBe("?step=income");
  });

  it("clears the error once a bracket is chosen, and Next goes on to the review", async () => {
    const user = userEvent.setup();
    openIncome();
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    await user.click(screen.getByLabelText("2.500 € bis unter 3.500 €"));
    expect(screen.queryByText("Bitte wählen Sie eine Einkommensstufe aus.")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    expect(window.location.search).toBe("?step=review");
    expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
  });

  it("shows the error in English", async () => {
    const user = userEvent.setup();
    openIncome();
    await user.click(screen.getByRole("button", { name: "English" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Please choose an income bracket.")).toBeVisible();
    expect(screen.getByLabelText("Under €1,500")).toHaveFocus();
  });

  it("goes back to details without losing the choice or the details", async () => {
    const user = userEvent.setup();
    openIncome();
    await user.click(screen.getByLabelText("3.500 € bis unter 5.000 €"));
    await user.click(screen.getByRole("button", { name: "Zurück" }));
    expect(window.location.search).toBe("?step=details");
    expect(screen.getByLabelText("Vorname")).toHaveValue("Erika");
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    expect(screen.getByLabelText("3.500 € bis unter 5.000 €")).toBeChecked();
  });

  it("works through the whole flow from an empty form", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(screen.getByLabelText("Vorname"), "Erika");
    await user.type(screen.getByLabelText("Nachname"), "Mustermann");
    await user.type(screen.getByLabelText("E-Mail-Adresse"), "erika@example.com");
    await user.type(screen.getByLabelText("Telefonnummer"), "+49 30 1234567");
    await user.type(screen.getByLabelText("Straße"), "Beispielstraße");
    await user.type(screen.getByLabelText("Hausnummer"), "12a");
    await user.type(screen.getByLabelText("Postleitzahl"), "10115");
    await user.type(screen.getByLabelText("Ort"), "Berlin");
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    await user.click(screen.getByLabelText("5.000 € und mehr"));
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    expect(window.location.search).toBe("?step=review");
  });
});
