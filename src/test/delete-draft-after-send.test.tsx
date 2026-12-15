import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { saveDraft } from "../lib/draft-storage";
import { COMPLETE } from "./fixtures";

function openReviewWithSavedDraft() {
  saveDraft(COMPLETE);
  window.history.replaceState(null, "", "/?step=review");
  return render(<App />);
}

const deleteDe = () => screen.queryByRole("button", { name: "Entwurf löschen" });
const deleteEn = () => screen.queryByRole("button", { name: "Delete draft" });

describe("Delete draft after the demo send (APF-16)", () => {
  it("shows Delete draft on the review before the send", () => {
    openReviewWithSavedDraft();
    expect(deleteDe()).toBeInTheDocument();
  });

  it("hides Delete draft after the send, in German and English", async () => {
    const user = userEvent.setup();
    openReviewWithSavedDraft();
    await user.click(screen.getByRole("button", { name: "Demo-Antrag senden" }));
    expect(screen.getByRole("button", { name: "Neuen Antrag beginnen" })).toBeInTheDocument();
    expect(deleteDe()).toBeNull();
    await user.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByRole("button", { name: "Start a new application" })).toBeInTheDocument();
    expect(deleteEn()).toBeNull();
  });

  it("shows Delete draft again once the new application has answers", async () => {
    const user = userEvent.setup();
    openReviewWithSavedDraft();
    await user.click(screen.getByRole("button", { name: "Demo-Antrag senden" }));
    await user.click(screen.getByRole("button", { name: "Neuen Antrag beginnen" }));
    expect(deleteDe()).toBeNull();
    await user.type(screen.getByLabelText("Vorname"), "Max");
    expect(deleteDe()).toBeInTheDocument();
  });
});
