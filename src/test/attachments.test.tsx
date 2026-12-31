import "fake-indexeddb/auto";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nProvider } from "../i18n/I18nContext";
import { AttachmentsPanel } from "../landlord/AttachmentsPanel";
import { checkBackupText, createBackup, restoreBackup, serializeBackup } from "../landlord/backup";
import {
  buildContractSnapshot,
  buildNebenkostenAttachmentBody,
  findMissingAttachments,
} from "../landlord/contract";
import { ContractPanel } from "../landlord/ContractPanel";
import { LANDLORD_DB_NAME, landlordRepository } from "../landlord/db";
import {
  LANDLORD_SCHEMA_VERSION,
  LandlordDataSchema,
  readLandlordData,
  type LandlordData,
} from "../landlord/schema";

function deleteDb(): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(LANDLORD_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function makePngBlob(): Blob {
  return new Blob(
    [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])],
    { type: "image/png" },
  );
}

function sampleData(): LandlordData {
  return LandlordDataSchema.parse({
    version: LANDLORD_SCHEMA_VERSION,
    landlordProfile: {
      name: "Demo Wohnen GmbH",
      street: "Musterstraße",
      houseNumber: "1",
      postalCode: "10115",
      city: "Berlin",
    },
    properties: [
      {
        id: "p1",
        name: "Musterhaus",
        street: "Lindenweg",
        houseNumber: "4",
        postalCode: "14467",
        city: "Potsdam",
        units: [
          {
            id: "apt-1",
            name: "Dachgeschoss",
            type: "apartment",
            use: "residential",
            floor: "DG",
            area: 65,
            ownerOccupied: false,
            parentId: null,
            kaltmieteCents: 90000,
            nebenkostenKind: "advance",
            nebenkostenCents: 20000,
            depositCents: 180000,
          },
          {
            id: "room-1",
            name: "Zimmer Süd",
            type: "room",
            use: "residential",
            floor: "DG",
            area: 18,
            ownerOccupied: false,
            parentId: "apt-1",
            kaltmieteCents: 45000,
            nebenkostenKind: "flat",
            nebenkostenCents: 9000,
            depositCents: 90000,
          },
        ],
      },
    ],
    tenancies: [
      {
        id: "ten-1",
        unitId: "room-1",
        applicationId: null,
        tenantName: "Lina Muster",
        startDate: "2027-03-01",
        endDate: "",
        rentCents: 45000,
        nebenkostenCents: 9000,
        depositKind: "fixed",
        depositCents: 90000,
        occupants: 1,
        paymentDueDay: 3,
        includedNebenkosten: "Heizung, Wasser, Strom",
        status: "draft",
      },
    ],
    propertyAttachments: [
      {
        id: "att-rules",
        propertyId: "p1",
        type: "house_rules",
        title: "Hausordnung 2027",
        source: "text",
        bodyText: "Ruhezeit ab 22 Uhr.",
        documentId: null,
        updatedAt: "2026-12-31T10:00:00.000Z",
      },
      {
        id: "att-waste",
        propertyId: "p1",
        type: "waste_separation",
        title: "Mülltrennung",
        source: "text",
        bodyText: "Papier blau, Restmüll schwarz.",
        documentId: null,
        updatedAt: "2026-12-31T10:00:00.000Z",
      },
    ],
    inventoryItems: [
      {
        id: "inv-bed",
        propertyId: "p1",
        unitId: "room-1",
        scope: "unit",
        name: "Bett 140x200",
        quantity: 1,
        condition: "Neuwertig",
        photoDocumentId: null,
      },
      {
        id: "inv-fridge",
        propertyId: "p1",
        unitId: null,
        scope: "shared",
        name: "Kühlschrank Gemeinschaftsküche",
        quantity: 1,
        condition: "Gut",
        photoDocumentId: null,
      },
    ],
  });
}

beforeEach(async () => {
  await deleteDb();
});

describe("APF-27: numbered contract attachments and inventory", () => {
  it("selects, reorders and numbers attachments automatically, including generated Nebenkosten and inventory", async () => {
    const user = userEvent.setup();
    await landlordRepository.loadExample(sampleData());

    // Select Nebenkosten, House Rules, Inventory
    const current = await landlordRepository.setTenancyAttachments("ten-1", [
      { kind: "generated_nebenkosten" },
      { kind: "property", attachmentId: "att-rules" },
      { kind: "generated_inventory" },
    ]);

    const snap = buildContractSnapshot(current, current.tenancies[0]!);
    expect(snap.attachments.map((a) => [a.number, a.titleDe])).toEqual([
      [1, "Nebenkosten- und Kautionsübersicht"],
      [2, "Hausordnung 2027"],
      [3, "Inventarliste"],
    ]);

    // Nebenkosten attachment uses the exact contract values
    const nkBody = buildNebenkostenAttachmentBody(
      "de",
      current.properties[0]!.units[1]!,
      current.tenancies[0]!,
    );
    expect(nkBody).toContain("450,00 EUR");
    expect(nkBody).toContain("90,00 EUR");
    expect(nkBody).toContain("900,00 EUR");
    expect(snap.attachments[0]!.bodyDe).toBe(nkBody);

    // Inventory separates private room items from shared area items
    expect(snap.attachments[2]!.bodyDe).toContain("Bett 140x200");
    expect(snap.attachments[2]!.bodyDe).toContain("Kühlschrank Gemeinschaftsküche");

    // Reorder via UI: move attachment 2 up to position 1
    let latest = current;
    render(
      <I18nProvider lang="de">
        <ContractPanel
          tenancy={latest.tenancies[0]!}
          data={latest}
          repository={landlordRepository}
          onDataChange={(d) => {
            latest = d;
          }}
          onClose={() => {}}
        />
      </I18nProvider>,
    );
    const upButtons = screen.getAllByRole("button", { name: "Hoch" });
    await user.click(upButtons[1]!);
    await waitFor(() => {
      expect(latest.tenancies[0]!.selectedAttachments[0]).toEqual({
        kind: "property",
        attachmentId: "att-rules",
      });
    });
  });

  it("warns about missing or incomplete selected attachments before finalising", () => {
    const data = sampleData();
    data.propertyAttachments.push({
      id: "att-missing-file",
      propertyId: "p1",
      type: "energy_costs",
      title: "Heizkosten 2026",
      source: "file",
      bodyText: "",
      documentId: null,
      updatedAt: "2026-12-31T10:00:00.000Z",
    });
    data.tenancies[0]!.selectedAttachments = [
      { kind: "property", attachmentId: "att-missing-file" },
      { kind: "property", attachmentId: "att-deleted" },
    ];
    const warnings = findMissingAttachments(data, data.tenancies[0]!);
    expect(warnings.map((w) => w.reason)).toEqual(["missing_file", "deleted"]);
  });

  it("shows a redaction reminder when uploading utility bill attachments", async () => {
    const user = userEvent.setup();
    const data = sampleData();
    render(
      <I18nProvider lang="de">
        <AttachmentsPanel
          property={data.properties[0]!}
          data={data}
          repository={landlordRepository}
          onDataChange={() => {}}
        />
      </I18nProvider>,
    );
    await user.selectOptions(screen.getByLabelText("Anlagentyp"), "energy_costs");
    await user.selectOptions(screen.getByLabelText("Quelle"), "file");
    expect(screen.getByText(/schwärzen/i)).toBeInTheDocument();
  });

  it("freezes attachment versions in the contract snapshot so later edits do not change finalised contracts", async () => {
    await landlordRepository.loadExample(sampleData());
    await landlordRepository.setTenancyAttachments("ten-1", [
      { kind: "property", attachmentId: "att-rules" },
      { kind: "generated_inventory" },
    ]);
    const finalised = await landlordRepository.finaliseTenancy("ten-1");
    expect(finalised.tenancies[0]!.contractSnapshot?.attachments[0]?.bodyDe).toBe(
      "Ruhezeit ab 22 Uhr.",
    );

    // Edit reusable property attachment after finalising
    const edited = await landlordRepository.savePropertyAttachment({
      id: "att-rules",
      propertyId: "p1",
      type: "house_rules",
      title: "Hausordnung 2028 (neu)",
      source: "text",
      bodyText: "Geänderte Hausordnung.",
      documentId: null,
      updatedAt: "2027-01-02T10:00:00.000Z",
    });

    const snapAtt = edited.tenancies[0]!.contractSnapshot?.attachments[0];
    expect(snapAtt?.titleDe).toBe("Hausordnung 2027");
    expect(snapAtt?.bodyDe).toBe("Ruhezeit ab 22 Uhr.");
  });

  it("migrates v7 data and round-trips attachments and inventory with private photos through backup", async () => {
    const migrated = readLandlordData({ version: 7, properties: [] });
    expect(migrated.version).toBe(LANDLORD_SCHEMA_VERSION);
    expect(migrated.propertyAttachments).toEqual([]);
    expect(migrated.inventoryItems).toEqual([]);

    await landlordRepository.loadExample(sampleData());
    await landlordRepository.saveInventoryItem(
      {
        id: "inv-desk",
        propertyId: "p1",
        unitId: "room-1",
        scope: "unit",
        name: "Schreibtisch",
        quantity: 1,
        condition: "Sehr gut",
        photoDocumentId: "photo-desk",
      },
      {
        record: {
          id: "photo-desk",
          ownerType: "unit",
          ownerId: "room-1",
          name: "desk.png",
          mimeType: "image/png",
          sizeBytes: 12,
          category: "inventory",
          documentDate: "2026-12-31",
          expiryDate: "",
          isListingPhoto: false,
          photoOrder: 0,
          isCover: false,
          createdAt: "2026-12-31T12:00:00.000Z",
        },
        blob: makePngBlob(),
      },
    );

    const backup = await createBackup();
    const json = serializeBackup(backup);
    await deleteDb();

    const checked = await checkBackupText(json);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    await restoreBackup(checked);

    const reloaded = await landlordRepository.load();
    expect(reloaded.propertyAttachments.length).toBe(2);
    expect(reloaded.inventoryItems.some((i) => i.id === "inv-desk")).toBe(true);
    expect(await landlordRepository.getDocumentBlob("photo-desk")).not.toBeNull();
  });
});
