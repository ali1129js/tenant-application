import { LANDLORD_SCHEMA_VERSION } from "../landlord/schema";
// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n/I18nContext";
import { backupStorage, LANDLORD_DB_NAME, landlordRepository } from "../landlord/db";
import {
  backupFileName,
  backupReminder,
  checkBackupText,
  createBackup,
  requestPersistentStorage,
  restoreBackup,
  serializeBackup,
  sha256Hex,
  canonicalJson,
} from "../landlord/backup";
import { BackupPanel } from "../landlord/BackupPanel";
import { DRAFT_KEY } from "../lib/draft-storage";
import type { DocumentRecord, LandlordData } from "../landlord/schema";

const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25]);
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

async function deleteDb() {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(LANDLORD_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

beforeEach(async () => {
  await deleteDb();
  localStorage.clear();
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await deleteDb();
});

function doc(
  id: string,
  ownerType: "property" | "unit",
  ownerId: string,
  mime: "application/pdf" | "image/png",
  size: number,
): DocumentRecord {
  return {
    id,
    ownerType,
    ownerId,
    name: id + (mime === "application/pdf" ? ".pdf" : ".png"),
    mimeType: mime,
    sizeBytes: size,
    category: mime === "application/pdf" ? "contract" : "photo",
    documentDate: "",
    expiryDate: "",
    isListingPhoto: mime !== "application/pdf",
    photoOrder: 0,
    isCover: mime !== "application/pdf",
    createdAt: "2026-12-30T10:00:00.000Z",
  };
}

/** A property with an apartment and one room in it, plus a contract and a listing photo. */
async function seed(): Promise<LandlordData> {
  await landlordRepository.saveProperty({
    id: "p1",
    name: "Demo Haus",
    street: "Beispielweg",
    houseNumber: "1",
    postalCode: "12345",
    city: "Berlin",
  });
  const base = { floor: "DG", area: 20, ownerOccupied: false };
  await landlordRepository.saveUnit("p1", {
    id: "apt",
    name: "Wohnung DG",
    type: "apartment",
    use: "residential",
    parentId: null,
    ...base,
  });
  await landlordRepository.saveUnit("p1", {
    id: "room",
    name: "Zimmer 1",
    type: "room",
    use: "residential",
    parentId: "apt",
    ...base,
  });
  await landlordRepository.addDocument(
    doc("d1", "unit", "apt", "application/pdf", PDF_BYTES.length),
    new Blob([PDF_BYTES], { type: "application/pdf" }),
  );
  return landlordRepository.addDocument(
    doc("d2", "unit", "room", "image/png", PNG_BYTES.length),
    new Blob([PNG_BYTES], { type: "image/png" }),
  );
}

const DRAFT = {
  version: 2,
  data: {
    firstName: "Erika",
    lastName: "Beispiel",
    email: "erika@example.test",
    phone: "",
    incomeBracket: "",
    street: "",
    houseNumber: "",
    postalCode: "",
    city: "",
  },
  savedAt: "2026-12-29T10:00:00.000Z",
};

async function resign(obj: Record<string, unknown>) {
  const { checksum: _old, ...payload } = obj;
  void _old;
  return JSON.stringify({ ...payload, checksum: await sha256Hex(canonicalJson(payload)) });
}

describe("APF-20 backup", () => {
  it("round trips landlord data, files, apartment-room links and the tenant draft", async () => {
    const before = await seed();
    localStorage.setItem(DRAFT_KEY, JSON.stringify(DRAFT));
    const text = serializeBackup(await createBackup());
    await deleteDb();
    localStorage.clear();
    expect((await landlordRepository.load()).properties).toHaveLength(0);

    const checked = await checkBackupText(text);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.counts).toEqual({
      properties: 1,
      units: 2,
      documents: 2,
      files: 2,
      tenantDraft: true,
    });
    const result = await restoreBackup(checked);
    expect(result.draft).toBe("restored");
    const after = await landlordRepository.load();
    expect(after).toEqual(before);
    expect(after.properties[0]?.units.find((u) => u.id === "room")?.parentId).toBe("apt");
    const pdf = await landlordRepository.getDocumentBlob("d1");
    expect(new Uint8Array(await pdf!.arrayBuffer())).toEqual(PDF_BYTES);
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY)!)).toEqual(DRAFT);
  });

  it("names the file with only the app name and the date", () => {
    expect(backupFileName(new Date(2026, 11, 30))).toBe(
      "tenant-application-backup-2026-12-30.json",
    );
  });

  it("rejects files that are not backups", async () => {
    expect(await checkBackupText("not json")).toEqual({ ok: false, problem: "not-json" });
    expect(await checkBackupText('{"hello":1}')).toEqual({ ok: false, problem: "not-backup" });
  });

  it("rejects a wrong checksum", async () => {
    await seed();
    const backup = JSON.parse(serializeBackup(await createBackup())) as Record<string, unknown>;
    (backup.landlord as { properties: { name: string }[] }).properties[0]!.name = "Changed";
    expect(await checkBackupText(JSON.stringify(backup))).toEqual({
      ok: false,
      problem: "checksum",
    });
  });

  it("rejects a broken reference and damaged file content", async () => {
    await seed();
    const backup = JSON.parse(serializeBackup(await createBackup())) as Record<string, unknown>;
    const landlord = backup.landlord as { documents: { ownerId: string }[] };
    landlord.documents[0]!.ownerId = "missing";
    expect(await checkBackupText(await resign(backup))).toEqual({
      ok: false,
      problem: "broken-reference",
    });

    const again = JSON.parse(serializeBackup(await createBackup())) as Record<string, unknown>;
    const files = again.files as { base64: string }[];
    files[0]!.base64 = btoa("xxxxxxxxxx");
    expect(await checkBackupText(await resign(again))).toEqual({
      ok: false,
      problem: "file-content",
    });
  });

  it("rejects a newer backup version and migrates older landlord data", async () => {
    await seed();
    const backup = JSON.parse(serializeBackup(await createBackup())) as Record<string, unknown>;
    expect(await checkBackupText(JSON.stringify({ ...backup, version: 99 }))).toEqual({
      ok: false,
      problem: "newer-version",
    });

    const old = JSON.parse(serializeBackup(await createBackup())) as Record<string, unknown>;
    (old.landlord as { version: number }).version = 1;
    const checked = await checkBackupText(await resign(old));
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.migratedFrom).toBe(1);
      expect(checked.data.version).toBe(LANDLORD_SCHEMA_VERSION);
      expect(checked.data.properties[0]?.units).toHaveLength(2);
    }
  });

  it("keeps a different local tenant draft and lists the conflict", async () => {
    await seed();
    localStorage.setItem(DRAFT_KEY, JSON.stringify(DRAFT));
    const text = serializeBackup(await createBackup());
    const other = { ...DRAFT, data: { ...DRAFT.data, firstName: "Max" } };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(other));
    const checked = await checkBackupText(text);
    if (!checked.ok) throw new Error("expected valid backup");
    const result = await restoreBackup(checked);
    expect(result.draft).toBe("conflict");
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY)!)).toEqual(other);
  });

  it("changes nothing when the write fails", async () => {
    const before = await seed();
    const text = serializeBackup(await createBackup());
    const checked = await checkBackupText(text);
    if (!checked.ok) throw new Error("expected valid backup");
    await landlordRepository.saveProperty({
      id: "p2",
      name: "Zweites Haus",
      street: "Weg",
      houseNumber: "2",
      postalCode: "12345",
      city: "Berlin",
    });
    const failing = {
      ...backupStorage,
      replaceAll: () => Promise.reject(new Error("QuotaExceededError")),
    };
    await expect(restoreBackup(checked, failing)).rejects.toThrow();
    const now = await landlordRepository.load();
    expect(now.properties.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(before.documents).toHaveLength(2);
  });

  it("reminds about missing and overdue backups", async () => {
    await seed();
    const meta = await backupStorage.readBackupMeta();
    expect(meta.lastChangeAt).not.toBeNull();
    expect(backupReminder(meta, true)).toBe("never-backed-up");
    const backedUp = await backupStorage.markBackedUp(new Date().toISOString());
    expect(backupReminder(backedUp, true)).toBe("none");
    const later = {
      lastChangeAt: "2026-12-20T00:00:00.000Z",
      lastBackupAt: "2026-12-10T00:00:00.000Z",
    };
    expect(backupReminder(later, true, new Date("2026-12-21T00:00:00.000Z"))).toBe("overdue");
    expect(backupReminder(later, true, new Date("2026-12-15T00:00:00.000Z"))).toBe("none");
    expect(backupReminder(later, false, new Date("2026-12-21T00:00:00.000Z"))).toBe("none");
  });

  it("reports denied persistent storage", async () => {
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: { persist: async () => false, persisted: async () => false },
    });
    expect(await requestPersistentStorage()).toBe(false);
  });

  it("verifies a file in the panel without restoring, and confirms before replacing", async () => {
    await seed();
    const text = serializeBackup(await createBackup());
    const downloads: string[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });
    await landlordRepository.saveProperty({
      id: "p2",
      name: "Zweites Haus",
      street: "Weg",
      houseNumber: "2",
      postalCode: "12345",
      city: "Berlin",
    });
    const data = await landlordRepository.load();
    const onRestored = vi.fn();
    render(
      <I18nProvider lang="en">
        <BackupPanel data={data} onRestored={onRestored} />
      </I18nProvider>,
    );
    expect(await screen.findByText("Backup")).toBeInTheDocument();
    const file = new File([text], "backup.json", { type: "application/json" });
    fireEvent.change(screen.getByLabelText("Choose a backup file"), { target: { files: [file] } });
    expect(await screen.findByText("Properties: 1")).toBeInTheDocument();
    expect((await landlordRepository.load()).properties).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Restore backup" }));
    expect(await screen.findByRole("button", { name: "Yes, replace" })).toBeInTheDocument();
    expect(downloads).toHaveLength(1);
    expect((await landlordRepository.load()).properties).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Yes, replace" }));
    await waitFor(() => expect(onRestored).toHaveBeenCalled());
    expect((await landlordRepository.load()).properties).toHaveLength(1);
  });
});
