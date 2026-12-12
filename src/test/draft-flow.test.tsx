import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { DRAFT_KEY, loadDraft, saveDraft } from "../lib/draft-storage";
import { COMPLETE, DETAILS_ONLY } from "./fixtures";

function stored() {
  const raw = localStorage.getItem(DRAFT_KEY);
  return raw === null
    ? null
    : (JSON.parse(raw) as { version: number; data: Record<string, string> });
}

describe("draft autosave in the app", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves typed answers after a pause and says so in a polite status", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<App />);
    expect(stored()).toBeNull();
    expect(screen.getByTestId("draft-status")).toHaveTextContent("");
    await user.type(screen.getByLabelText("Vorname"), "Erika");
    expect(stored()).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(stored()?.version).toBe(1);
    expect(stored()?.data.firstName).toBe("Erika");
    expect(screen.getByTestId("draft-status")).toHaveTextContent("Entwurf gespeichert");
  });

  it("restores the saved draft after a reload", () => {
    saveDraft(DETAILS_ONLY);
    render(<App />);
    expect(screen.getByLabelText("Vorname")).toHaveValue("Erika");
    expect(screen.getByLabelText("E-Mail-Adresse")).toHaveValue("erika@example.com");
  });

  it("starts empty, says the old draft was kept and does not delete it", () => {
    localStorage.setItem(DRAFT_KEY, "{broken");
    render(<App />);
    expect(screen.getByLabelText("Vorname")).toHaveValue("");
    expect(screen.getByText(/Sicherung in diesem Browser/)).toBeInTheDocument();
    expect(localStorage.getItem(DRAFT_KEY)).toBe("{broken");
    expect(Object.keys(localStorage).some((k) => k.startsWith(`${DRAFT_KEY}.backup.`))).toBe(true);
  });

  it("deletes the draft only after a confirm step, and Keep leaves it", async () => {
    const user = userEvent.setup();
    saveDraft(COMPLETE);
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Entwurf löschen" }));
    expect(screen.getByText("Gespeicherten Entwurf löschen und neu beginnen?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Entwurf behalten" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Entwurf behalten" }));
    expect(screen.getByRole("button", { name: "Entwurf löschen" })).toHaveFocus();
    expect(loadDraft().status).toBe("restored");

    await user.click(screen.getByRole("button", { name: "Entwurf löschen" }));
    await user.click(screen.getByRole("button", { name: "Ja, Entwurf löschen" }));
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(screen.getByLabelText("Vorname")).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Entwurf löschen" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
  });

  it("does not bring the deleted draft back after the autosave delay", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    saveDraft(COMPLETE);
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Entwurf löschen" }));
    await user.click(screen.getByRole("button", { name: "Ja, Entwurf löschen" }));
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });
});
