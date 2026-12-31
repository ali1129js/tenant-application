import "fake-indexeddb/auto";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nProvider } from "../i18n/I18nContext";
import { checkBackupText, createBackup, restoreBackup, serializeBackup } from "../landlord/backup";
import { CONTRACT_DISCLAIMER } from "../landlord/contract";
import { LANDLORD_DB_NAME, landlordRepository } from "../landlord/db";
import {
  buildInitialProtocol,
  buildWohnungsgeberConfirmation,
  canIssueWohnungsgeberConfirmation,
} from "../landlord/handover";
import { HandoverPanel } from "../landlord/HandoverPanel";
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
            sharedFacilities: "Küche und Bad im DG",
          },
          {
            id: "storage-1",
            name: "Kellerabteil West",
            type: "basement",
            use: "non-residential",
            floor: "KG",
            area: 10,
            ownerOccupied: false,
            parentId: null,
          },
        ],
      },
    ],
    tenancies: [
      {
        id: "ten-room",
        unitId: "room-1",
        applicationId: null,
        tenantName: "Lina Muster",
        startDate: "2027-02-01",
        endDate: "",
        rentCents: 45000,
        nebenkostenCents: 9000,
        depositKind: "fixed",
        depositCents: 90000,
        occupants: 1,
        status: "final",
      },
      {
        id: "ten-storage",
        unitId: "storage-1",
        applicationId: null,
        tenantName: "Lager Kunde",
        startDate: "2027-02-01",
        endDate: "",
        rentCents: 7500,
        nebenkostenCents: 0,
        depositKind: "none",
        depositCents: null,
        occupants: 1,
        status: "final",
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
        condition: "Sehr gut",
        photoDocumentId: null,
      },
      {
        id: "inv-washer",
        propertyId: "p1",
        unitId: null,
        scope: "shared",
        name: "Waschmaschine",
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

describe("APF-26: move-in and move-out handover protocols and Section 19 BMG", () => {
  it("pre-populates room protocol with private room, shared facilities and APF-27 inventory, and compares at move-out", async () => {
    const data = await landlordRepository.loadExample(sampleData());
    const property = data.properties[0]!;
    const room = property.units[1]!;
    const tenancy = data.tenancies[0]!;

    const moveIn = buildInitialProtocol(data, property, room, tenancy, "move_in", "de");
    expect(moveIn.rooms.map((r) => [r.roomName, r.scope])).toEqual([
      ["Zimmer Süd", "private"],
      ["Küche und Bad im DG", "shared"],
    ]);
    expect(moveIn.inventory.map((i) => [i.name, i.scope])).toEqual([
      ["Bett 140x200", "unit"],
      ["Waschmaschine", "shared"],
    ]);

    moveIn.meters[0]!.reading = "12345";
    moveIn.rooms[0]!.condition = "Frisch gestrichen";
    const savedIn = await landlordRepository.saveHandoverProtocol(moveIn);

    const moveOut = buildInitialProtocol(savedIn, property, room, tenancy, "move_out", "de");
    expect(moveOut.rooms.length).toBe(2);
    expect(moveOut.meters[0]!.reading).toBe("");
    moveOut.meters[0]!.reading = "13100";
    const savedOut = await landlordRepository.saveHandoverProtocol(moveOut);
    expect(savedOut.handoverProtocols.length).toBe(2);

    // Render panel, open move-out, check side-by-side move-in value and print view disclaimer
    const user = userEvent.setup();
    render(
      <I18nProvider lang="de">
        <HandoverPanel
          property={property}
          unit={room}
          data={savedOut}
          repository={landlordRepository}
          onDataChange={() => {}}
        />
      </I18nProvider>,
    );
    await user.click(screen.getByRole("button", { name: "Auszugsprotokoll bearbeiten" }));
    expect(screen.getByText(/Einzug: 12345/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Druckvorschau öffnen" }));
    expect(screen.getAllByText(CONTRACT_DISCLAIMER.de).length).toBeGreaterThanOrEqual(1);
  });

  it("offers Section 19 BMG Wohnungsgeberbestätigung for residential move-in only, never for storage", async () => {
    const data = await landlordRepository.loadExample(sampleData());
    const property = data.properties[0]!;
    const room = property.units[1]!;
    const storage = property.units[2]!;
    const roomTenancy = data.tenancies[0]!;
    const storageTenancy = data.tenancies[1]!;

    expect(canIssueWohnungsgeberConfirmation(room)).toBe(true);
    expect(canIssueWohnungsgeberConfirmation(storage)).toBe(false);

    const moveIn = buildInitialProtocol(data, property, room, roomTenancy, "move_in", "de");
    moveIn.additionalResidents = "Tom Muster";
    const bmg = buildWohnungsgeberConfirmation(data, property, room, roomTenancy, moveIn);
    expect(bmg).not.toBeNull();
    expect(bmg?.landlordName).toBe("Demo Wohnen GmbH");
    expect(bmg?.eventType).toBe("Einzug");
    expect(bmg?.moveInDate).toBe("2027-02-01");
    expect(bmg?.residents).toEqual(["Lina Muster", "Tom Muster"]);

    const storageProto = buildInitialProtocol(
      data,
      property,
      storage,
      storageTenancy,
      "move_in",
      "de",
    );
    expect(
      buildWohnungsgeberConfirmation(data, property, storage, storageTenancy, storageProto),
    ).toBeNull();

    // UI on storage unit does not show the BMG button
    const savedStorage = await landlordRepository.saveHandoverProtocol(storageProto);
    render(
      <I18nProvider lang="de">
        <HandoverPanel
          property={property}
          unit={storage}
          data={savedStorage}
          repository={landlordRepository}
          onDataChange={() => {}}
        />
      </I18nProvider>,
    );
    expect(screen.queryByRole("button", { name: /Wohnungsgeberbestätigung/i })).toBeNull();
  });

  it("migrates v8 data and round-trips protocols with linked private photos through backup", async () => {
    const migrated = readLandlordData({ version: 8, properties: [] });
    expect(migrated.version).toBe(LANDLORD_SCHEMA_VERSION);
    expect(migrated.handoverProtocols).toEqual([]);

    const data = await landlordRepository.loadExample(sampleData());
    const moveIn = buildInitialProtocol(
      data,
      data.properties[0]!,
      data.properties[0]!.units[1]!,
      data.tenancies[0]!,
      "move_in",
      "de",
    );
    await landlordRepository.saveHandoverProtocol(moveIn);
    await landlordRepository.addHandoverPhoto(
      moveIn.id,
      {
        id: "proto-photo-1",
        ownerType: "unit",
        ownerId: "room-1",
        name: "meter.png",
        mimeType: "image/png",
        sizeBytes: 12,
        category: "photo",
        documentDate: "2027-02-01",
        expiryDate: "",
        isListingPhoto: false,
        photoOrder: 0,
        isCover: false,
        createdAt: "2027-02-01T10:00:00.000Z",
      },
      makePngBlob(),
    );

    const backup = await createBackup();
    const json = serializeBackup(backup);
    await deleteDb();

    const checked = await checkBackupText(json);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    await restoreBackup(checked);

    const reloaded = await landlordRepository.load();
    expect(reloaded.handoverProtocols.length).toBe(1);
    expect(reloaded.handoverProtocols[0]!.photoDocumentIds).toEqual(["proto-photo-1"]);
    expect(await landlordRepository.getDocumentBlob("proto-photo-1")).not.toBeNull();
  });
});
