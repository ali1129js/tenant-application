// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { I18nProvider } from "../i18n/I18nContext";
import { LANDLORD_DB_NAME, landlordRepository, type LandlordRepository } from "../landlord/db";
import { DocumentsPanel } from "../landlord/DocumentsPanel";
import { stripJpegMetadataBytes, validateDocumentFile } from "../landlord/files";
import {
  documentsForOwner,
  listingPhotosForOwner,
  MAX_DOCUMENT_BYTES,
  type LandlordData,
} from "../landlord/schema";

const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00,
]);
// Minimal JPEG with an APP1 EXIF/GPS segment (FF E1 00 08 "Exif-NUL") followed by SOS (FF DA) and EOI (FF D9)
const JPG_WITH_EXIF = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0xff, 0xda, 0x00, 0x02,
  0xff, 0xd9,
]);

function makeFile(name: string, type: string, bytes: Uint8Array): File {
  const f = new File([new Uint8Array(bytes)], name, { type });
  if (typeof f.arrayBuffer !== "function") {
    Object.defineProperty(f, "arrayBuffer", { value: async () => new Uint8Array(bytes).buffer });
  }
  return f;
}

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
});

afterEach(async () => {
  cleanup();
  await deleteDb();
});

describe("APF-19 file validation and metadata stripping", () => {
  it("rejects unsupported, mismatched, empty, and oversized files", async () => {
    const txt = makeFile("notes.txt", "text/plain", new TextEncoder().encode("hello"));
    expect(await validateDocumentFile(txt)).toEqual({ ok: false, reason: "unsupported" });

    const fakePdf = makeFile("fake.pdf", "application/pdf", new TextEncoder().encode("not a pdf"));
    expect(await validateDocumentFile(fakePdf)).toEqual({ ok: false, reason: "mismatched" });

    const fakeJpg = makeFile("fake.jpg", "image/jpeg", PNG_BYTES);
    expect(await validateDocumentFile(fakeJpg)).toEqual({ ok: false, reason: "mismatched" });

    const empty = makeFile("empty.pdf", "application/pdf", new Uint8Array(0));
    expect(await validateDocumentFile(empty)).toEqual({ ok: false, reason: "empty" });

    const big = new File([new Uint8Array(10)], "huge.pdf", { type: "application/pdf" });
    Object.defineProperty(big, "size", { value: MAX_DOCUMENT_BYTES + 1 });
    expect(await validateDocumentFile(big)).toEqual({ ok: false, reason: "oversized" });

    const validPdf = makeFile("contract.pdf", "application/pdf", PDF_BYTES);
    const ok = await validateDocumentFile(validPdf);
    expect(ok.ok).toBe(true);
  });

  it("strips EXIF/GPS APP1 metadata segments from JPEG bytes", () => {
    const stripped = stripJpegMetadataBytes(JPG_WITH_EXIF);
    // APP1 marker (FF E1) and "Exif" must be gone, SOI (FF D8) and EOI (FF D9) preserved
    expect(stripped[0]).toBe(0xff);
    expect(stripped[1]).toBe(0xd8);
    expect(stripped[stripped.length - 2]).toBe(0xff);
    expect(stripped[stripped.length - 1]).toBe(0xd9);
    const asText = new TextDecoder().decode(stripped);
    expect(asText).not.toContain("Exif");
  });
});

describe("APF-19 DocumentsPanel and IndexedDB storage", () => {
  it("uploads files, persists Blobs across reload, filters by category, and deletes after confirmation", async () => {
    let currentData: LandlordData = await landlordRepository.saveProperty({
      id: "prop-1",
      name: "Musterhaus",
      street: "Beispielstr.",
      houseNumber: "1",
      postalCode: "10115",
      city: "Berlin",
    });

    const { rerender } = render(
      <I18nProvider lang="en">
        <DocumentsPanel
          ownerType="property"
          ownerId="prop-1"
          ownerName="Musterhaus"
          documents={currentData.documents}
          repository={landlordRepository}
          onDataChange={(d) => {
            currentData = d;
          }}
        />
      </I18nProvider>,
    );

    // Fictional data notice is shown
    expect(screen.getByText(/fictional example files only/i)).toBeTruthy();

    // Upload a PDF under contract_attachment
    const fileInput = screen.getByLabelText("Upload file") as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [makeFile("anlage1.pdf", "application/pdf", PDF_BYTES)] },
    });

    await waitFor(() => expect(currentData.documents).toHaveLength(1));

    // Upload a PNG under inventory
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "inventory" } });
    fireEvent.change(fileInput, {
      target: { files: [makeFile("inv.png", "image/png", PNG_BYTES)] },
    });

    await waitFor(() => expect(currentData.documents).toHaveLength(2));

    // Reload from IndexedDB and verify metadata + Blob persisted
    const reloaded = await landlordRepository.load();
    expect(reloaded.documents).toHaveLength(2);
    const pdfBlob = await landlordRepository.getDocumentBlob(reloaded.documents[0]!.id);
    expect(pdfBlob).not.toBeNull();
    expect(pdfBlob!.size).toBe(PDF_BYTES.length);

    // Rerender with reloaded docs and test category filter
    rerender(
      <I18nProvider lang="en">
        <DocumentsPanel
          ownerType="property"
          ownerId="prop-1"
          ownerName="Musterhaus"
          documents={reloaded.documents}
          repository={landlordRepository}
          onDataChange={(d) => {
            currentData = d;
          }}
        />
      </I18nProvider>,
    );

    expect(screen.getByText("anlage1.pdf")).toBeTruthy();
    expect(screen.getByText("inv.png")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Filter by category"), {
      target: { value: "inventory" },
    });
    expect(screen.queryByText("anlage1.pdf")).toBeNull();
    expect(screen.getByText("inv.png")).toBeTruthy();

    // Delete asks for confirmation
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText("Delete inv.png?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(currentData.documents).toHaveLength(1));
  });

  it("excludes private files and PDFs from listing photos, and separates apartment and room documents", async () => {
    await landlordRepository.saveProperty({
      id: "prop-1",
      name: "Musterhaus",
      street: "Beispielstr.",
      houseNumber: "1",
      postalCode: "10115",
      city: "Berlin",
    });
    await landlordRepository.saveUnit("prop-1", {
      id: "apt-1",
      name: "Dachgeschoss",
      type: "apartment",
      use: "residential",
      floor: "DG",
      area: 65,
      ownerOccupied: false,
      parentId: null,
    });
    await landlordRepository.saveUnit("prop-1", {
      id: "room-1",
      name: "Zimmer 1",
      type: "room",
      use: "residential",
      floor: "DG",
      area: 16,
      ownerOccupied: false,
      parentId: "apt-1",
    });

    // Add a private PDF to apartment (even if isListingPhoto: true is passed, PDF must stay private!)
    await landlordRepository.addDocument(
      {
        id: "doc-apt-pdf",
        ownerType: "unit",
        ownerId: "apt-1",
        name: "apt-contract.pdf",
        mimeType: "application/pdf",
        sizeBytes: PDF_BYTES.length,
        category: "contract",
        documentDate: "2026-12-01",
        expiryDate: "",
        isListingPhoto: false,
        photoOrder: 0,
        isCover: false,
        createdAt: "2026-12-01T10:00:00Z",
      },
      new Blob([PDF_BYTES], { type: "application/pdf" }),
    );

    // Add a private image to room-1 and a listing photo to room-1
    await landlordRepository.addDocument(
      {
        id: "doc-room-private",
        ownerType: "unit",
        ownerId: "room-1",
        name: "room-bill.png",
        mimeType: "image/png",
        sizeBytes: PNG_BYTES.length,
        category: "nebenkosten",
        documentDate: "",
        expiryDate: "",
        isListingPhoto: false,
        photoOrder: 0,
        isCover: false,
        createdAt: "2026-12-01T10:01:00Z",
      },
      new Blob([PNG_BYTES], { type: "image/png" }),
    );
    const data = await landlordRepository.addDocument(
      {
        id: "doc-room-photo",
        ownerType: "unit",
        ownerId: "room-1",
        name: "room-view.jpg",
        mimeType: "image/jpeg",
        sizeBytes: JPG_WITH_EXIF.length,
        category: "photo",
        documentDate: "",
        expiryDate: "",
        isListingPhoto: true,
        photoOrder: 0,
        isCover: true,
        createdAt: "2026-12-01T10:02:00Z",
      },
      new Blob([JPG_WITH_EXIF], { type: "image/jpeg" }),
    );

    // Strict separation: room does NOT inherit apartment's private contract
    const roomDocs = documentsForOwner(data, "unit", "room-1");
    expect(roomDocs.map((d) => d.id)).toEqual(["doc-room-private", "doc-room-photo"]);

    // Apartment listing does NOT include room's private files or room's photos, nor apartment's private PDF
    expect(listingPhotosForOwner(data, "unit", "apt-1")).toEqual([]);
    // Room listing photos exclude its private image
    expect(listingPhotosForOwner(data, "unit", "room-1").map((d) => d.id)).toEqual([
      "doc-room-photo",
    ]);
  });

  it("shows a storage quota alert and keeps existing files when IndexedDB quota is exceeded", async () => {
    const existing = await landlordRepository.saveProperty({
      id: "prop-1",
      name: "Musterhaus",
      street: "Beispielstr.",
      houseNumber: "1",
      postalCode: "10115",
      city: "Berlin",
    });
    const withOne = await landlordRepository.addDocument(
      {
        id: "doc-keep",
        ownerType: "property",
        ownerId: "prop-1",
        name: "existing.pdf",
        mimeType: "application/pdf",
        sizeBytes: PDF_BYTES.length,
        category: "contract",
        documentDate: "",
        expiryDate: "",
        isListingPhoto: false,
        photoOrder: 0,
        isCover: false,
        createdAt: "2026-12-01T10:00:00Z",
      },
      new Blob([PDF_BYTES], { type: "application/pdf" }),
    );

    const quotaRepo: LandlordRepository = {
      ...landlordRepository,
      async addDocument() {
        throw new DOMException("Storage quota exceeded", "QuotaExceededError");
      },
    };

    render(
      <I18nProvider lang="en">
        <DocumentsPanel
          ownerType="property"
          ownerId="prop-1"
          ownerName={existing.properties[0]!.name}
          documents={withOne.documents}
          repository={quotaRepo}
          onDataChange={() => {}}
        />
      </I18nProvider>,
    );

    const fileInput = screen.getByLabelText("Upload file") as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [makeFile("another.pdf", "application/pdf", PDF_BYTES)] },
    });

    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/storage is full/i));
    // Existing file is still displayed and stored
    expect(screen.getByText("existing.pdf")).toBeTruthy();
    const after = await landlordRepository.load();
    expect(after.documents.map((d) => d.id)).toEqual(["doc-keep"]);
  });
});
