import { DRAFT_KEY, clearDraft, loadDraft, migrateDraft, saveDraft } from "../lib/draft-storage";
import { EMPTY_DRAFT } from "../form/application";
import { COMPLETE } from "./fixtures";

/** What an old draft becomes: its answers, plus empty address fields. */
const OLD_COMPLETE = { ...COMPLETE, street: "", houseNumber: "", postalCode: "", city: "" };

const V0_FIXTURE = {
  version: 0,
  data: {
    firstName: "Erika",
    lastName: "Mustermann",
    email: "erika@example.com",
    phone: "+49 30 1234567",
    income: "2500-to-3500",
  },
  savedAt: "2026-12-01T10:00:00.000Z",
};

function backupKeys(): string[] {
  return Object.keys(localStorage).filter((k) => k.startsWith(`${DRAFT_KEY}.backup.`));
}

describe("draft storage", () => {
  it("starts empty on a first visit and writes nothing", () => {
    expect(loadDraft()).toEqual({ status: "empty", draft: EMPTY_DRAFT });
    expect(localStorage.length).toBe(0);
  });

  it("saves under the versioned key as { version, data, savedAt } and loads it back", () => {
    expect(saveDraft(COMPLETE, new Date("2026-12-12T09:00:00.000Z"))).toBe(true);
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "")).toEqual({
      version: 2,
      data: COMPLETE,
      savedAt: "2026-12-12T09:00:00.000Z",
    });
    expect(loadDraft()).toEqual({
      status: "restored",
      draft: COMPLETE,
      savedAt: "2026-12-12T09:00:00.000Z",
    });
  });

  const V1_FIXTURE = {
    version: 1,
    data: {
      firstName: "Erika",
      lastName: "Mustermann",
      email: "erika@example.com",
      phone: "+49 30 1234567",
      incomeBracket: "2500-to-3500",
    },
    savedAt: "2026-12-05T10:00:00.000Z",
  };

  it("migrates a version 1 draft (before the address) and adds empty address fields", () => {
    expect(migrateDraft(V1_FIXTURE)).toEqual({
      version: 2,
      data: { ...V1_FIXTURE.data, street: "", houseNumber: "", postalCode: "", city: "" },
      savedAt: "2026-12-05T10:00:00.000Z",
    });
    localStorage.setItem(DRAFT_KEY, JSON.stringify(V1_FIXTURE));
    const loaded = loadDraft();
    expect(loaded.status).toBe("restored");
    expect(loaded.draft).toEqual({
      ...OLD_COMPLETE,
      street: "",
      houseNumber: "",
      postalCode: "",
      city: "",
    });
    expect(backupKeys()).toEqual([]);
    expect(localStorage.getItem(DRAFT_KEY)).toBe(JSON.stringify(V1_FIXTURE));
  });

  it("migrates a version 0 draft (income renamed to incomeBracket)", () => {
    expect(migrateDraft(V0_FIXTURE)).toEqual({
      version: 2,
      data: OLD_COMPLETE,
      savedAt: "2026-12-01T10:00:00.000Z",
    });
    localStorage.setItem(DRAFT_KEY, JSON.stringify(V0_FIXTURE));
    const loaded = loadDraft();
    expect(loaded.status).toBe("restored");
    expect(loaded.draft).toEqual(OLD_COMPLETE);
    expect(backupKeys()).toEqual([]);
  });

  it.each([
    ["unparseable text", "{not json"],
    ["an unknown version", JSON.stringify({ version: 7, data: {}, savedAt: "x" })],
    ["a wrong shape", JSON.stringify({ version: 2, data: { firstName: 3 }, savedAt: "x" })],
  ])("keeps %s as a backup, leaves it in place and starts empty", (_name, raw) => {
    localStorage.setItem(DRAFT_KEY, raw);
    const loaded = loadDraft();
    expect(loaded.status).toBe("kept");
    expect(loaded.draft).toEqual(EMPTY_DRAFT);
    const keys = backupKeys();
    expect(keys).toHaveLength(1);
    expect(localStorage.getItem(keys[0] ?? "")).toBe(raw);
    expect(localStorage.getItem(DRAFT_KEY)).toBe(raw);
  });

  it("backs up an unreadable value before a new save replaces it", () => {
    localStorage.setItem(DRAFT_KEY, "garbage");
    saveDraft(COMPLETE, new Date(1000));
    expect(localStorage.getItem(`${DRAFT_KEY}.backup.1000`)).toBe("garbage");
    expect(loadDraft().status).toBe("restored");
  });

  it("deletes only the draft, never the backups", () => {
    localStorage.setItem(DRAFT_KEY, "garbage");
    loadDraft();
    clearDraft();
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(backupKeys()).toHaveLength(1);
  });
});
