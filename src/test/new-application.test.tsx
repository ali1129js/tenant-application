import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { DRAFT_KEY, saveDraft } from "../lib/draft-storage";
import { COMPLETE } from "./fixtures";

function openReviewWithSavedDraft() {
  saveDraft(COMPLETE);
  window.history.replaceState(null, "", "/?step=review");
  return render(<App />);
}

async function sendDemo(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Demo-Antrag senden" }));
}

function ring() {
  return screen.getByRole("progressbar");
}

describe("starting a new application after the demo send (APF-13)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("offers a Start-a-new-application button in the confirmation, in German and English", async () => {
    const user = userEvent.setup();
    openReviewWithSavedDraft();
    await sendDemo(user);
    expect(screen.getByRole("button", { name: "Neuen Antrag beginnen" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByRole("button", { name: "Start a new application" })).toBeInTheDocument();
  });

  it("does not offer it before the send", () => {
    openReviewWithSavedDraft();
    expect(screen.queryByRole("button", { name: "Neuen Antrag beginnen" })).toBeNull();
  });

  it("resets to an empty step 1 with focus on the heading and the ring back at 0%", async () => {
    const user = userEvent.setup();
    openReviewWithSavedDraft();
    expect(ring()).toHaveAttribute("aria-valuenow", "100");
    await sendDemo(user);
    expect(screen.getByRole("status")).toHaveTextContent("DEMO-");

    await user.click(screen.getByRole("button", { name: "Neuen Antrag beginnen" }));

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Schritt 1 von 3");
    expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
    expect(new URLSearchParams(window.location.search).get("step")).toBe("details");
    expect(screen.getByLabelText("Vorname")).toHaveValue("");
    expect(screen.getByLabelText("E-Mail-Adresse")).toHaveValue("");
    expect(ring()).toHaveAttribute("aria-valuenow", "0");
    expect(screen.queryByRole("status", { name: /DEMO-/ })).toBeNull();
    expect(document.body).not.toHaveTextContent("DEMO-");
  });

  it("clears the reference, so the next send makes a fresh one", async () => {
    const user = userEvent.setup();
    openReviewWithSavedDraft();
    await sendDemo(user);
    const first = screen.getByRole("status").querySelector("strong")?.textContent;
    await user.click(screen.getByRole("button", { name: "Neuen Antrag beginnen" }));

    await user.type(screen.getByLabelText("Vorname"), "Erika");
    await user.type(screen.getByLabelText("Nachname"), "Mustermann");
    await user.type(screen.getByLabelText("E-Mail-Adresse"), "erika@example.com");
    await user.type(screen.getByLabelText("Telefonnummer"), "+49 30 1234567");
    await user.type(screen.getByLabelText("Straße"), "Beispielstraße");
    await user.type(screen.getByLabelText("Hausnummer"), "12a");
    await user.type(screen.getByLabelText("Postleitzahl"), "10115");
    await user.type(screen.getByLabelText("Ort"), "Berlin");
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    await user.click(screen.getByRole("radio", { name: /^2\.500 € bis/ }));
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    expect(screen.queryByRole("status")).toBeNull();
    await sendDemo(user);
    const second = screen.getByRole("status").querySelector("strong")?.textContent;
    expect(first).toMatch(/^DEMO-/);
    expect(second).toMatch(/^DEMO-/);
  });

  it("drops the saved draft at the send, so a reload shows an empty form", async () => {
    const user = userEvent.setup();
    const { unmount } = openReviewWithSavedDraft();
    expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull();
    await sendDemo(user);
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();

    unmount();
    window.history.replaceState(null, "", "/");
    render(<App />);
    expect(screen.getByLabelText("Vorname")).toHaveValue("");
    expect(ring()).toHaveAttribute("aria-valuenow", "0");
  });

  it("does not write the sent application back with the autosave timer or on leaving", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    openReviewWithSavedDraft();
    await sendDemo(user);
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("saves the new application's answers again after the reset", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    openReviewWithSavedDraft();
    await sendDemo(user);
    await user.click(screen.getByRole("button", { name: "Neuen Antrag beginnen" }));
    await user.type(screen.getByLabelText("Vorname"), "Max");
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    const raw = localStorage.getItem(DRAFT_KEY);
    expect(raw).not.toBeNull();
    expect((JSON.parse(raw ?? "{}") as { data: { firstName: string } }).data.firstName).toBe("Max");
  });
});
