import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { COMPLETE, DETAILS_ONLY } from "./fixtures";

function openAt(search: string) {
  window.history.replaceState(null, "", `/${search}`);
}

function stepParam(): string | null {
  return new URLSearchParams(window.location.search).get("step");
}

function heading() {
  return screen.getByRole("heading", { level: 2 });
}

describe("step shell and URL", () => {
  it("starts on the first step and writes it into the URL", () => {
    render(<App />);
    expect(heading()).toHaveTextContent("Schritt 1 von 3: Persönliche Angaben");
    expect(stepParam()).toBe("details");
  });

  it("sends a typed address for a later step back to the first incomplete one", () => {
    openAt("?step=review");
    render(<App />);
    expect(heading()).toHaveTextContent("Schritt 1 von 3");
    expect(stepParam()).toBe("details");
  });

  it("treats an unknown step like no step", () => {
    openAt("?step=summary");
    render(<App />);
    expect(heading()).toHaveTextContent("Schritt 1 von 3");
    expect(stepParam()).toBe("details");
  });

  it("lets a typed address through when the steps before it are valid", () => {
    openAt("?step=income");
    render(<App initialDraft={DETAILS_ONLY} />);
    expect(heading()).toHaveTextContent("Schritt 2 von 3: Einkommen");
    expect(stepParam()).toBe("income");
  });

  it("stops a typed review address at the first incomplete step", () => {
    openAt("?step=review");
    render(<App initialDraft={DETAILS_ONLY} />);
    expect(heading()).toHaveTextContent("Schritt 2 von 3: Einkommen");
    expect(stepParam()).toBe("income");
  });

  it("keeps the rest of the address and shows the step in English", async () => {
    openAt("?utm=x&step=income");
    const user = userEvent.setup();
    render(<App initialDraft={COMPLETE} />);
    await user.click(screen.getByRole("button", { name: "English" }));
    expect(heading()).toHaveTextContent("Step 2 of 3: Income");
    expect(new URLSearchParams(window.location.search).get("utm")).toBe("x");
  });
});

describe("moving between steps", () => {
  it("pushes a history entry for each move, and back and forward restore the step", async () => {
    const user = userEvent.setup();
    render(<App initialDraft={COMPLETE} />);
    const start = window.history.length;

    await user.click(screen.getByRole("button", { name: /Weiter/ }));
    expect(stepParam()).toBe("income");
    await user.click(screen.getByRole("button", { name: /Weiter/ }));
    expect(stepParam()).toBe("review");
    expect(window.history.length).toBe(start + 2);

    act(() => window.history.back());
    await waitFor(() => expect(heading()).toHaveTextContent("Schritt 2 von 3"));
    expect(stepParam()).toBe("income");

    act(() => window.history.back());
    await waitFor(() => expect(heading()).toHaveTextContent("Schritt 1 von 3"));

    act(() => window.history.forward());
    await waitFor(() => expect(heading()).toHaveTextContent("Schritt 2 von 3"));
    act(() => window.history.forward());
    await waitFor(() => expect(heading()).toHaveTextContent("Schritt 3 von 3: Überprüfung"));
  });

  it("does not let history jump to a step the draft has not earned", async () => {
    render(<App />);
    expect(stepParam()).toBe("details");
    // Simulates a history entry (or a pasted link) that asks for the review.
    window.history.pushState(null, "", "/?step=review");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() => expect(stepParam()).toBe("details"));
    expect(heading()).toHaveTextContent("Schritt 1 von 3");
  });

  it("moves focus to the step heading on Next, Back and history changes, not on first load", async () => {
    const user = userEvent.setup();
    openAt("?step=details");
    render(<App initialDraft={COMPLETE} />);
    expect(heading()).not.toHaveFocus();
    expect(heading()).toHaveAttribute("tabindex", "-1");

    await user.click(screen.getByRole("button", { name: /Weiter/ }));
    expect(heading()).toHaveFocus();
    expect(heading()).toHaveTextContent("Schritt 2 von 3");

    await user.click(screen.getByRole("button", { name: /Zurück/ }));
    expect(heading()).toHaveFocus();
    expect(heading()).toHaveTextContent("Schritt 1 von 3");

    await user.click(screen.getByRole("button", { name: /Weiter/ }));
    (document.activeElement as HTMLElement).blur();
    act(() => window.history.back());
    await waitFor(() => expect(heading()).toHaveTextContent("Schritt 1 von 3"));
    expect(heading()).toHaveFocus();
  });

  it("keeps Next off on a placeholder step until the step is complete", () => {
    openAt("?step=income");
    render(<App initialDraft={DETAILS_ONLY} />);
    expect(screen.getByRole("button", { name: /Weiter/ })).toBeDisabled();
  });
});

describe("stepper", () => {
  it("marks the current step and locks the steps that are out of reach", () => {
    render(<App />);
    const nav = screen.getByRole("navigation", { name: "Schritte des Formulars" });
    const items = within(nav).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Persönliche Angaben");
    expect(items[0]).toHaveTextContent("aktuell");
    expect(items[0]?.querySelector('[aria-current="step"]')).not.toBeNull();
    expect(items[1]).toHaveTextContent("gesperrt");
    expect(items[2]).toHaveTextContent("gesperrt");
    expect(within(nav).queryAllByRole("button")).toHaveLength(0);
  });

  it("marks finished steps as done and lets the visitor go back to them", async () => {
    const user = userEvent.setup();
    openAt("?step=income");
    render(<App initialDraft={DETAILS_ONLY} />);
    const nav = screen.getByRole("navigation", { name: "Schritte des Formulars" });
    const items = within(nav).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("erledigt");
    expect(items[1]).toHaveTextContent("aktuell");
    expect(items[2]).toHaveTextContent("gesperrt");
    await user.click(within(nav).getByRole("button", { name: /Persönliche Angaben/ }));
    expect(stepParam()).toBe("details");
    expect(heading()).toHaveFocus();
  });
});

describe("demo notice", () => {
  it("shows on every step, in both languages", async () => {
    const user = userEvent.setup();
    openAt("?step=details");
    render(<App initialDraft={COMPLETE} />);
    for (const expected of ["Schritt 1", "Schritt 2", "Schritt 3"]) {
      expect(heading()).toHaveTextContent(expected);
      expect(screen.getByRole("note")).toHaveTextContent(
        "Nur eine Demo: Die Demo Wohnen GmbH ist erfunden",
      );
      expect(screen.getByRole("note")).toBeVisible();
      const next = screen.queryByRole("button", { name: /Weiter/ });
      if (next) await user.click(next);
    }
    await user.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByRole("note")).toHaveTextContent(
      "Demo only: Demo Wohnen GmbH is made up. Nothing is sent or stored anywhere except this browser.",
    );
  });
});
