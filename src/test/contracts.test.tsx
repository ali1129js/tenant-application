import "fake-indexeddb/auto";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nProvider } from "../i18n/I18nContext";
import { checkBackupText, createBackup, restoreBackup, serializeBackup } from "../landlord/backup";
import {
  CONTRACT_DISCLAIMER,
  buildContractSnapshot,
  defaultTemplateForUnit,
  validateContractInput,
} from "../landlord/contract";
import { ContractPanel } from "../landlord/ContractPanel";
import { LANDLORD_DB_NAME, landlordRepository } from "../landlord/db";
import {
  LANDLORD_SCHEMA_VERSION,
  LandlordDataSchema,
  readLandlordData,
  type LandlordData,
  type Tenancy,
} from "../landlord/schema";

function deleteDb(): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(LANDLORD_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function makePdfBlob(): Blob {
  return new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a])], {
    type: "application/pdf",
  });
}

function makePdfFile(name = "signed-contract.pdf"): File {
  return new File([makePdfBlob()], name, { type: "application/pdf" });
}

function baseData(): LandlordData {
  return LandlordDataSchema.parse({
    version: LANDLORD_SCHEMA_VERSION,
    landlordProfile: {
      name: "Demo Wohnen GmbH",
      street: "Musterstraße",
      houseNumber: "12",
      postalCode: "10115",
      city: "Berlin",
      bundesland: "Berlin",
      email: "kontakt@demo-wohnen.example",
      phone: "+49 30 5550100",
      iban: "DE89370400440532013000",
      bic: "COBADEFFXXX",
      bankName: "Demo Bank",
    },
    properties: [
      {
        id: "prop-1",
        name: "Musterhaus Nord",
        street: "Lindenweg",
        houseNumber: "4",
        postalCode: "14467",
        city: "Potsdam",
        bundesland: "Brandenburg",
        houseRules: "Ruhezeiten von 22:00 bis 06:00 Uhr. Treppenhaus wöchentlich reinigen.",
        units: [
          {
            id: "apt-1",
            name: "Dachgeschosswohnung",
            type: "apartment",
            use: "residential",
            floor: "DG",
            area: 72,
            ownerOccupied: false,
            parentId: null,
            kaltmieteCents: 98000,
            nebenkostenKind: "advance",
            nebenkostenCents: 22000,
            depositCents: 196000,
            sharedFacilities: "Küche, Bad, Flur",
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
            furnishing: "Bett, Schreibtisch, Kleiderschrank",
            sharedFacilities: "Gemeinschaftsküche und Bad im DG",
          },
          {
            id: "room-2",
            name: "Zimmer Nord",
            type: "room",
            use: "residential",
            floor: "DG",
            area: 16,
            ownerOccupied: false,
            parentId: "apt-1",
          },
          {
            id: "storage-1",
            name: "Kellerabteil West",
            type: "basement",
            use: "non-residential",
            floor: "KG",
            area: 12,
            ownerOccupied: false,
            parentId: null,
            kaltmieteCents: 8000,
            nebenkostenKind: "included",
            nebenkostenCents: 0,
            depositCents: 16000,
          },
        ],
      },
    ],
    tenancies: [
      {
        id: "ten-apt",
        unitId: "apt-1",
        applicationId: null,
        tenantName: "Max Beispiel",
        tenantAddress: "Alte Gasse 2, 10117 Berlin",
        tenantEmail: "max@example.com",
        tenantPhone: "",
        startDate: "2027-02-01",
        endDate: "",
        rentCents: 98000,
        nebenkostenCents: 22000,
        depositKind: "fixed",
        depositCents: 196000,
        occupants: 2,
        initialCondition: "Frisch gestrichen",
        handoverTime: "10:00",
        returnTime: "12:00",
        paymentDueDay: 3,
        includedNebenkosten: "Wasser, Heizung, Müllabfuhr",
        parkingIncluded: true,
        individualAgreements: "Haustiere nach Absprache erlaubt.",
        status: "draft",
        listingReview: false,
      },
    ],
  });
}

beforeEach(async () => {
  await deleteDb();
});

describe("APF-28: contract templates, snapshots, printing and signed copies", () => {
  it("picks the right default template and renders apartment, room and storage contracts", () => {
    const data = baseData();
    const aptUnit = data.properties[0]!.units[0]!;
    const roomUnit = data.properties[0]!.units[1]!;
    const storageUnit = data.properties[0]!.units[3]!;

    expect(defaultTemplateForUnit(aptUnit)).toBe("apartment");
    expect(defaultTemplateForUnit(roomUnit)).toBe("room");
    expect(defaultTemplateForUnit(storageUnit)).toBe("storage");

    // 1. Whole apartment lists its child rooms, house rules, individual agreements & Bundesland
    const aptSnap = buildContractSnapshot(data, data.tenancies[0]!);
    const aptDe = aptSnap.clausesDe.map((c) => c.body).join("\n");
    expect(aptSnap.templateId).toBe("apartment");
    expect(aptDe).toContain("Zimmer Süd, Zimmer Nord");
    expect(aptDe).toContain("Ruhezeiten von 22:00 bis 06:00 Uhr");
    expect(aptDe).toContain("Haustiere nach Absprache erlaubt.");
    expect(aptDe).toContain("Brandenburg");
    expect(aptDe).toContain("1960,00 EUR");

    // 2. Room contract names private room, furnishing and shared facilities
    const roomTenancy: Tenancy = {
      ...data.tenancies[0]!,
      id: "ten-room",
      unitId: "room-1",
      rentCents: 45000,
      nebenkostenCents: 9000,
      depositCents: 90000,
    };
    const roomSnap = buildContractSnapshot(data, roomTenancy);
    const roomDe = roomSnap.clausesDe.map((c) => c.body).join("\n");
    expect(roomSnap.templateId).toBe("room");
    expect(roomDe).toContain("Privates Zimmer: Zimmer Süd");
    expect(roomDe).toContain("Gemeinschaftsküche und Bad im DG");
    expect(roomDe).toContain("Bett, Schreibtisch, Kleiderschrank");

    // 3. Storage contract uses storage template
    const storageTenancy: Tenancy = {
      ...data.tenancies[0]!,
      id: "ten-storage",
      unitId: "storage-1",
      rentCents: 8000,
      nebenkostenCents: 0,
      depositCents: 16000,
    };
    const storageSnap = buildContractSnapshot(data, storageTenancy);
    const storageDe = storageSnap.clausesDe.map((c) => c.body).join("\n");
    expect(storageSnap.templateId).toBe("storage");
    expect(storageDe).toContain("Lager- oder Nutzfläche");
  });

  it("lists missing required fields and disables printing until filled", () => {
    const data = baseData();
    data.landlordProfile.name = "";
    data.tenancies[0]!.rentCents = null;
    data.tenancies[0]!.depositKind = "agreed";

    const missing = validateContractInput(data, data.tenancies[0]!);
    expect(missing).toEqual(["landlordName", "rent", "deposit"]);

    render(
      <I18nProvider lang="de">
        <ContractPanel
          tenancy={data.tenancies[0]!}
          data={data}
          repository={landlordRepository}
          onDataChange={() => {}}
          onClose={() => {}}
        />
      </I18nProvider>,
    );

    const printBtn = screen.getByRole("button", { name: /drucken/i });
    expect(printBtn).toBeDisabled();
    expect(screen.getAllByText(CONTRACT_DISCLAIMER.de).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Name des Vermieters/i)).toBeInTheDocument();
  });

  it("shows German signing version and English informational translation with disclaimer", async () => {
    const user = userEvent.setup();
    const data = baseData();

    render(
      <I18nProvider lang="de">
        <ContractPanel
          tenancy={data.tenancies[0]!}
          data={data}
          repository={landlordRepository}
          onDataChange={() => {}}
          onClose={() => {}}
        />
      </I18nProvider>,
    );

    const printBtn = screen.getByRole("button", { name: /drucken/i });
    expect(printBtn).toBeEnabled();
    expect(screen.getByText(/Maßgebliche Vertragsfassung/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Englisch/i }));
    expect(screen.getByText(/Informational translation/i)).toBeInTheDocument();
    expect(screen.getAllByText(CONTRACT_DISCLAIMER.en).length).toBeGreaterThanOrEqual(1);
  });

  it("freezes an immutable contract snapshot on finalise so later edits do not alter it", async () => {
    const data = baseData();
    await landlordRepository.loadExample(data);
    const finalised = await landlordRepository.finaliseTenancy("ten-apt");
    const snap = finalised.tenancies.find((t) => t.id === "ten-apt")?.contractSnapshot;
    expect(snap).not.toBeNull();
    expect(snap?.landlord.name).toBe("Demo Wohnen GmbH");
    expect(snap?.unit.name).toBe("Dachgeschosswohnung");

    // Edit landlord profile and property house rules after finalising
    await landlordRepository.saveLandlordProfile({
      ...data.landlordProfile,
      name: "Geänderter Vermieter AG",
    });
    const afterEdit = await landlordRepository.saveProperty({
      id: "prop-1",
      name: "Umbenanntes Haus",
      street: "Lindenweg",
      houseNumber: "4",
      postalCode: "14467",
      city: "Potsdam",
      bundesland: "Berlin",
      houseRules: "Neue Hausordnung",
    });

    const snapAfter = afterEdit.tenancies.find((t) => t.id === "ten-apt")?.contractSnapshot;
    expect(snapAfter?.landlord.name).toBe("Demo Wohnen GmbH");
    expect(snapAfter?.property.houseRules).toContain("Ruhezeiten von 22:00");
  });

  it("allows an earlier finalised tenancy (migrated from v6) to generate its snapshot once", async () => {
    const migrated = readLandlordData({
      version: 6,
      properties: baseData().properties,
      tenancies: [
        {
          ...baseData().tenancies[0]!,
          status: "final",
          contractSnapshot: undefined,
        },
      ],
    });
    expect(migrated.version).toBe(LANDLORD_SCHEMA_VERSION);
    expect(migrated.tenancies[0]!.contractSnapshot).toBeNull();

    await landlordRepository.loadExample({
      ...migrated,
      landlordProfile: baseData().landlordProfile,
    });
    const generated = await landlordRepository.generateRetroactiveContractSnapshot("ten-apt");
    const snap = generated.tenancies[0]!.contractSnapshot;
    expect(snap).not.toBeNull();
    expect(snap?.retroactive).toBe(true);
    expect(snap?.generatedAt).toBeTruthy();

    // Cannot generate a second time
    await expect(
      landlordRepository.generateRetroactiveContractSnapshot("ten-apt"),
    ).rejects.toThrow();
  });

  it("uploads a signed copy as a private document and round-trips everything through backup", async () => {
    const data = baseData();
    await landlordRepository.loadExample(data);
    await landlordRepository.finaliseTenancy("ten-apt");

    const file = makePdfFile();
    const withSigned = await landlordRepository.attachSignedContract(
      "ten-apt",
      {
        id: "signed-doc-1",
        ownerType: "unit",
        ownerId: "apt-1",
        name: file.name,
        mimeType: "application/pdf",
        sizeBytes: file.size,
        category: "contract",
        documentDate: "2026-12-31",
        expiryDate: "",
        isListingPhoto: false,
        photoOrder: 0,
        isCover: false,
        createdAt: "2026-12-31T12:00:00.000Z",
      },
      makePdfBlob(),
    );

    const tenancy = withSigned.tenancies.find((t) => t.id === "ten-apt");
    expect(tenancy?.signedContractDocumentId).toBe("signed-doc-1");
    expect(withSigned.documents.find((d) => d.id === "signed-doc-1")?.isListingPhoto).toBe(false);

    // Backup & restore round trip
    const backup = await createBackup();
    const text = serializeBackup(backup);
    await deleteDb();

    const checked = await checkBackupText(text);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    await restoreBackup(checked);

    const reloaded = await landlordRepository.load();
    expect(reloaded.landlordProfile.name).toBe("Demo Wohnen GmbH");
    expect(reloaded.tenancies[0]!.contractSnapshot?.templateId).toBe("apartment");
    expect(reloaded.tenancies[0]!.signedContractDocumentId).toBe("signed-doc-1");
    const blob = await landlordRepository.getDocumentBlob("signed-doc-1");
    expect(blob).not.toBeNull();

    // Remove signed copy
    const afterRemove = await landlordRepository.removeSignedContract("ten-apt");
    expect(afterRemove.tenancies[0]!.signedContractDocumentId).toBeNull();
    expect(afterRemove.documents.find((d) => d.id === "signed-doc-1")).toBeUndefined();
  });
});
