import {
  DocumentRecordSchema,
  emptyLandlordData,
  LandlordDataSchema,
  HandoverProtocolSchema,
  InventoryItemSchema,
  LandlordProfileSchema,
  PropertyAttachmentSchema,
  PropertySchema,
  readLandlordData,
} from "./schema";
import { buildContractSnapshot } from "./contract";
import {
  conflictMessage,
  findTenancyConflicts,
  relatedUnitIds,
  tenancyIsCurrentOrFuture,
} from "./occupancy";
import { newId } from "./schema";
import type {
  DocumentOwnerType,
  DocumentRecord,
  LandlordData,
  HandoverProtocol,
  InventoryItem,
  LandlordProfile,
  PropertyAttachment,
  TenancyAttachmentSelection,
  Property,
  PropertyFields,
  Unit,
  UnitFileFields,
  UnitInput,
  EnergyCertificate,
  ListingPosting,
  Enquiry,
  Viewing,
  UnitApplication,
  UnitDraft,
  Tenancy,
  CostBill,
} from "./schema";

/** Separate from the tenant drafts in localStorage, which this module never touches. */
export const LANDLORD_DB_NAME = "tenant-application-landlord";
export const LANDLORD_DB_VERSION = 2;
const STORE = "workspace";
const BLOBS_STORE = "document_blobs";

function blobSurvivesStructuredClone(): boolean {
  try {
    return (
      typeof structuredClone === "function" && structuredClone(new Blob(["x"])) instanceof Blob
    );
  } catch {
    return false;
  }
}

async function toStoredBlob(blob: Blob): Promise<Blob | { bytes: ArrayBuffer; type: string }> {
  if (blobSurvivesStructuredClone()) return blob;
  return { bytes: await blob.arrayBuffer(), type: blob.type };
}

function fromStoredBlob(raw: unknown): Blob | null {
  if (raw instanceof Blob) return raw;
  if (raw && typeof raw === "object" && "bytes" in raw && "type" in raw) {
    const rec = raw as { bytes: ArrayBuffer; type: string };
    return new Blob([rec.bytes], { type: rec.type });
  }
  return null;
}

const KEY = "current";

export interface LandlordRepository {
  load(): Promise<LandlordData>;
  saveProperty(fields: PropertyFields): Promise<LandlordData>;
  saveUnit(propertyId: string, unit: UnitInput): Promise<LandlordData>;
  saveUnitFile(unitId: string, fields: UnitFileFields): Promise<LandlordData>;
  duplicateUnit(unitId: string, copyLabel: string): Promise<LandlordData>;
  setUnitArchived(unitId: string, archived: boolean): Promise<LandlordData>;
  loadExample(example: LandlordData): Promise<LandlordData>;
  addDocument(record: DocumentRecord, blob: Blob): Promise<LandlordData>;
  getDocumentBlob(documentId: string): Promise<Blob | null>;
  updateDocument(
    documentId: string,
    patch: Partial<
      Pick<
        DocumentRecord,
        "category" | "documentDate" | "expiryDate" | "isListingPhoto" | "isCover"
      >
    >,
    replacementBlob?: Blob,
  ): Promise<LandlordData>;
  reorderListingPhoto(
    ownerType: DocumentOwnerType,
    ownerId: string,
    documentId: string,
    direction: "up" | "down",
  ): Promise<LandlordData>;
  deleteDocument(documentId: string): Promise<LandlordData>;
  saveEnergy(propertyId: string, energy: EnergyCertificate): Promise<LandlordData>;
  addListingPosting(unitId: string, posting: ListingPosting): Promise<LandlordData>;
  deleteListingPosting(unitId: string, postingId: string): Promise<LandlordData>;
  saveEnquiry(enquiry: Enquiry): Promise<LandlordData>;
  deleteEnquiry(enquiryId: string): Promise<LandlordData>;
  saveViewing(viewing: Viewing): Promise<LandlordData>;
  deleteViewing(viewingId: string): Promise<LandlordData>;
  saveUnitDraft(draft: UnitDraft): Promise<LandlordData>;
  clearUnitDraft(unitId: string): Promise<LandlordData>;
  /** Saves the application and only then removes that unit's draft, in one transaction. */
  submitUnitApplication(application: UnitApplication): Promise<LandlordData>;
  setApplicationChosen(applicationId: string, chosen: boolean): Promise<LandlordData>;
  deleteApplication(applicationId: string): Promise<LandlordData>;
  saveTenancy(tenancy: Tenancy): Promise<LandlordData>;
  finaliseTenancy(tenancyId: string): Promise<LandlordData>;
  endTenancy(tenancyId: string, endDate: string): Promise<LandlordData>;
  deleteTenancy(tenancyId: string): Promise<LandlordData>;
  saveCostBill(bill: CostBill): Promise<LandlordData>;
  deleteCostBill(billId: string): Promise<LandlordData>;
  saveLandlordProfile(profile: LandlordProfile): Promise<LandlordData>;
  generateRetroactiveContractSnapshot(tenancyId: string): Promise<LandlordData>;
  attachSignedContract(
    tenancyId: string,
    record: DocumentRecord,
    blob: Blob,
  ): Promise<LandlordData>;
  removeSignedContract(tenancyId: string): Promise<LandlordData>;
  savePropertyAttachment(
    attachment: PropertyAttachment,
    file?: { record: DocumentRecord; blob: Blob },
  ): Promise<LandlordData>;
  deletePropertyAttachment(attachmentId: string): Promise<LandlordData>;
  saveInventoryItem(
    item: InventoryItem,
    photo?: { record: DocumentRecord; blob: Blob },
  ): Promise<LandlordData>;
  deleteInventoryItem(itemId: string): Promise<LandlordData>;
  setTenancyAttachments(
    tenancyId: string,
    selections: TenancyAttachmentSelection[],
  ): Promise<LandlordData>;
  saveHandoverProtocol(protocol: HandoverProtocol): Promise<LandlordData>;
  addHandoverPhoto(protocolId: string, record: DocumentRecord, blob: Blob): Promise<LandlordData>;
  removeHandoverPhoto(protocolId: string, documentId: string): Promise<LandlordData>;
  deleteHandoverProtocol(protocolId: string): Promise<LandlordData>;
}

const LISTING_KEYS = [
  "name",
  "area",
  "kaltmieteCents",
  "nebenkostenKind",
  "nebenkostenCents",
  "depositCents",
  "availableFrom",
  "furnishing",
  "sharedFacilities",
  "advertisingMode",
] as const;

function listingFieldsChanged(before: Unit, after: Partial<Unit>): boolean {
  return LISTING_KEYS.some(
    (key) => key in after && JSON.stringify(after[key]) !== JSON.stringify(before[key]),
  );
}

/** APF-21: editing an apartment's advertising mode or shared facilities marks it and its rooms. */
function markApartmentListingChanges(units: Unit[], incoming: UnitInput): Unit[] {
  const before = units.find((u) => u.id === incoming.id);
  const merged = before ? mergeUnitEdit(before, incoming) : (incoming as Unit);
  const now = new Date().toISOString();
  const apartmentChanged =
    before !== undefined &&
    before.type === "apartment" &&
    (before.advertisingMode !== merged.advertisingMode ||
      before.sharedFacilities !== merged.sharedFacilities);
  const ownChanged = before !== undefined && listingFieldsChanged(before, merged);
  return units.map((u) => {
    if (u.id === incoming.id) {
      return ownChanged || apartmentChanged ? { ...merged, listingChangedAt: now } : merged;
    }
    if (apartmentChanged && u.parentId === incoming.id) return { ...u, listingChangedAt: now };
    return u;
  });
}

const FILE_KEYS = [
  "code",
  "kaltmieteCents",
  "nebenkostenKind",
  "nebenkostenCents",
  "depositCents",
  "availableFrom",
  "furnishing",
  "sharedFacilities",
  "privateNotes",
  "advertisingMode",
  "archived",
] as const;

/** The unit form edits only the APF-17 details, so an edit keeps the saved unit file and archive flag. */
function mergeUnitEdit(other: Unit, incoming: UnitInput): Unit {
  const merged: Record<string, unknown> = { ...other, ...incoming };
  const given = incoming as Record<string, unknown>;
  for (const key of FILE_KEYS) {
    if (given[key] === undefined) merged[key] = other[key];
  }
  return merged as Unit;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = globalThis.indexedDB.open(LANDLORD_DB_NAME, LANDLORD_DB_VERSION);
    } catch (error) {
      reject(error instanceof Error ? error : new Error("IndexedDB is not available"));
      return;
    }
    let rejected = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(BLOBS_STORE)) db.createObjectStore(BLOBS_STORE);
    };
    request.onsuccess = () => {
      const db = request.result;
      if (rejected) {
        db.close();
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not open IndexedDB"));
    request.onblocked = () => {
      rejected = true;
      reject(new Error("IndexedDB is blocked"));
    };
  });
}

/** Reads and, with a change, writes in one transaction, so two tabs cannot mix their changes. */
async function run(change?: (data: LandlordData) => unknown): Promise<LandlordData> {
  const db = await openDatabase();
  try {
    return await new Promise<LandlordData>((resolve, reject) => {
      let transaction: IDBTransaction;
      let result: LandlordData = emptyLandlordData();
      let failure: unknown;
      try {
        transaction = db.transaction(STORE, change ? "readwrite" : "readonly");
        const store = transaction.objectStore(STORE);
        const request = store.get(KEY);
        request.onsuccess = () => {
          try {
            const current = readLandlordData(request.result as unknown);
            if (change) {
              result = LandlordDataSchema.parse(change(current));
              store.put(result, KEY);
              markChanged(store);
            } else {
              result = current;
            }
          } catch (error) {
            failure = error;
            transaction.abort();
          }
        };
        transaction.oncomplete = () => resolve(result);
        transaction.onabort = () =>
          reject(
            failure instanceof Error
              ? failure
              : (transaction.error ?? new Error("IndexedDB transaction aborted")),
          );
        transaction.onerror = () => {
          failure ??= transaction.error;
        };
      } catch (error) {
        reject(error instanceof Error ? error : new Error("IndexedDB transaction failed"));
      }
    });
  } finally {
    db.close();
  }
}

export const landlordRepository: LandlordRepository = {
  load: () => run(),

  saveProperty(fields) {
    return run((data) => {
      const existing = data.properties.find((property) => property.id === fields.id);
      if (existing) {
        return {
          ...data,
          properties: data.properties.map((property) =>
            property.id === fields.id
              ? {
                  ...property,
                  ...fields,
                  energy: fields.energy ?? property.energy,
                  units: property.units,
                }
              : property,
          ),
        };
      }
      const created: Property = PropertySchema.parse({ ...fields, units: [] });
      return { ...data, properties: [...data.properties, created] };
    });
  },

  saveUnit(propertyId, unit) {
    return run((data) => {
      if (!data.properties.some((property) => property.id === propertyId)) {
        throw new Error("Unknown property");
      }
      const before = data.properties
        .flatMap((property) => property.units)
        .find((item) => item.id === unit.id);
      const nextProperties = data.properties.map((property) => {
        if (property.id !== propertyId) return property;
        const exists = property.units.some((other) => other.id === unit.id);
        return {
          ...property,
          units: exists
            ? markApartmentListingChanges(property.units, unit)
            : [...property.units, unit],
        };
      });
      const moved = before !== undefined && "parentId" in unit && unit.parentId !== before.parentId;
      if (moved) {
        const next = LandlordDataSchema.parse({ ...data, properties: nextProperties });
        for (const tenancy of next.tenancies) {
          if (tenancy.unitId !== unit.id || tenancy.status !== "final") continue;
          const conflicts = findTenancyConflicts(next, tenancy);
          if (conflicts.length > 0)
            throw new Error("Moving this room overlaps " + conflictMessage(conflicts));
        }
      }
      return { ...data, properties: nextProperties };
    });
  },

  saveUnitFile(unitId, fields) {
    return run((data) => {
      if (!data.properties.some((p) => p.units.some((u) => u.id === unitId))) {
        throw new Error("Unknown unit");
      }
      return {
        ...data,
        properties: data.properties.map((property) => ({
          ...property,
          units: property.units.map((unit) =>
            unit.id === unitId
              ? {
                  ...unit,
                  ...fields,
                  listingChangedAt: listingFieldsChanged(unit, fields)
                    ? new Date().toISOString()
                    : unit.listingChangedAt,
                }
              : unit,
          ),
        })),
      };
    });
  },

  duplicateUnit(unitId, copyLabel) {
    return run((data) => {
      const property = data.properties.find((p) => p.units.some((u) => u.id === unitId));
      const source = property?.units.find((u) => u.id === unitId);
      if (!property || !source) throw new Error("Unknown unit");
      const copyId = newId();
      const copy: Unit = {
        ...source,
        id: copyId,
        name: (source.name + " " + copyLabel).slice(0, 200),
        archived: false,
      };
      // An apartment brings copies of its rooms, each with a new id, in the same apartment.
      const roomCopies: Unit[] = property.units
        .filter((u) => u.parentId === source.id)
        .map((room) => ({ ...room, id: newId(), parentId: copyId, archived: false }));
      return {
        ...data,
        properties: data.properties.map((p) =>
          p.id === property.id ? { ...p, units: [...p.units, copy, ...roomCopies] } : p,
        ),
      };
    });
  },

  setUnitArchived(unitId, archived) {
    return run((data) => {
      if (!data.properties.some((p) => p.units.some((u) => u.id === unitId))) {
        throw new Error("Unknown unit");
      }
      if (archived) {
        const today = new Date().toISOString().slice(0, 10);
        const affected = new Set<string>([unitId]);
        for (const property of data.properties) {
          for (const unit of property.units) if (unit.parentId === unitId) affected.add(unit.id);
        }
        const blocking = data.tenancies.find(
          (tenancy) => affected.has(tenancy.unitId) && tenancyIsCurrentOrFuture(tenancy, today),
        );
        if (blocking) {
          throw new Error("This unit has a current or future tenancy and cannot be archived");
        }
      }
      return {
        ...data,
        properties: data.properties.map((property) => ({
          ...property,
          units: property.units.map((unit) =>
            // Archiving an apartment also archives its rooms, and restoring it restores them.
            unit.id === unitId || unit.parentId === unitId ? { ...unit, archived } : unit,
          ),
        })),
      };
    });
  },

  loadExample(example) {
    return run((data) => {
      if (data.properties.length > 0) throw new Error("The landlord area is not empty");
      return example;
    });
  },

  async addDocument(record, blob) {
    const storedBlob = await toStoredBlob(blob);
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let result: LandlordData = emptyLandlordData();
        let failure: unknown;
        try {
          const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
          const store = tx.objectStore(STORE);
          const blobs = tx.objectStore(BLOBS_STORE);
          const req = store.get(KEY);
          req.onsuccess = () => {
            try {
              const current = readLandlordData(req.result as unknown);
              const sameOwnerPhotos = current.documents.filter(
                (d) =>
                  d.ownerType === record.ownerType &&
                  d.ownerId === record.ownerId &&
                  d.isListingPhoto,
              );
              const nextOrder =
                sameOwnerPhotos.length > 0
                  ? Math.max(...sameOwnerPhotos.map((d) => d.photoOrder)) + 1
                  : 0;
              const normalized: DocumentRecord = {
                ...record,
                isListingPhoto:
                  record.mimeType === "application/pdf" ? false : record.isListingPhoto,
                photoOrder: record.isListingPhoto ? nextOrder : 0,
                isCover:
                  record.mimeType === "application/pdf"
                    ? false
                    : record.isListingPhoto && sameOwnerPhotos.length === 0
                      ? true
                      : record.isCover,
              };
              const docs = normalized.isCover
                ? current.documents.map((d) =>
                    d.ownerType === normalized.ownerType && d.ownerId === normalized.ownerId
                      ? { ...d, isCover: false }
                      : d,
                  )
                : current.documents;
              result = LandlordDataSchema.parse({ ...current, documents: [...docs, normalized] });
              blobs.put(storedBlob, normalized.id);
              store.put(result, KEY);
              markChanged(store);
            } catch (error) {
              failure = error;
              tx.abort();
            }
          };
          tx.oncomplete = () => resolve(result);
          tx.onabort = () =>
            reject(
              failure instanceof Error
                ? failure
                : (tx.error ?? new Error("IndexedDB transaction aborted")),
            );
          tx.onerror = () => {
            failure ??= tx.error;
          };
        } catch (error) {
          reject(error instanceof Error ? error : new Error("IndexedDB transaction failed"));
        }
      });
    } finally {
      db.close();
    }
  },

  async getDocumentBlob(documentId) {
    const db = await openDatabase();
    try {
      return await new Promise<Blob | null>((resolve, reject) => {
        const tx = db.transaction(BLOBS_STORE, "readonly");
        const req = tx.objectStore(BLOBS_STORE).get(documentId);
        req.onsuccess = () => resolve(fromStoredBlob(req.result));
        req.onerror = () => reject(req.error ?? new Error("Could not read document blob"));
      });
    } finally {
      db.close();
    }
  },

  async updateDocument(documentId, patch, replacementBlob) {
    const storedReplacement = replacementBlob ? await toStoredBlob(replacementBlob) : undefined;
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let result: LandlordData = emptyLandlordData();
        let failure: unknown;
        try {
          const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
          const store = tx.objectStore(STORE);
          const blobs = tx.objectStore(BLOBS_STORE);
          const req = store.get(KEY);
          req.onsuccess = () => {
            try {
              const current = readLandlordData(req.result as unknown);
              const target = current.documents.find((d) => d.id === documentId);
              if (!target) throw new Error("Unknown document");
              const isPdf = target.mimeType === "application/pdf";
              const nextIsPhoto = isPdf ? false : (patch.isListingPhoto ?? target.isListingPhoto);
              const nextIsCover = !nextIsPhoto ? false : (patch.isCover ?? target.isCover);
              const sameOwnerPhotos = current.documents.filter(
                (d) =>
                  d.id !== documentId &&
                  d.ownerType === target.ownerType &&
                  d.ownerId === target.ownerId &&
                  d.isListingPhoto,
              );
              const nextOrder =
                nextIsPhoto && !target.isListingPhoto
                  ? sameOwnerPhotos.length > 0
                    ? Math.max(...sameOwnerPhotos.map((d) => d.photoOrder)) + 1
                    : 0
                  : target.photoOrder;
              const autoCover =
                nextIsPhoto && !target.isListingPhoto && sameOwnerPhotos.length === 0;
              const finalCover = nextIsCover || autoCover;
              const docs = current.documents.map((d) => {
                if (d.id === documentId) {
                  return {
                    ...d,
                    ...patch,
                    isListingPhoto: nextIsPhoto,
                    isCover: finalCover,
                    photoOrder: nextIsPhoto ? nextOrder : 0,
                    sizeBytes: replacementBlob ? replacementBlob.size : d.sizeBytes,
                  };
                }
                if (
                  finalCover &&
                  d.ownerType === target.ownerType &&
                  d.ownerId === target.ownerId
                ) {
                  return { ...d, isCover: false };
                }
                return d;
              });
              result = LandlordDataSchema.parse({ ...current, documents: docs });
              if (storedReplacement) blobs.put(storedReplacement, documentId);
              store.put(result, KEY);
              markChanged(store);
            } catch (error) {
              failure = error;
              tx.abort();
            }
          };
          tx.oncomplete = () => resolve(result);
          tx.onabort = () =>
            reject(
              failure instanceof Error
                ? failure
                : (tx.error ?? new Error("IndexedDB transaction aborted")),
            );
          tx.onerror = () => {
            failure ??= tx.error;
          };
        } catch (error) {
          reject(error instanceof Error ? error : new Error("IndexedDB transaction failed"));
        }
      });
    } finally {
      db.close();
    }
  },

  reorderListingPhoto(ownerType, ownerId, documentId, direction) {
    return run((data) => {
      const photos = data.documents
        .filter((d) => d.ownerType === ownerType && d.ownerId === ownerId && d.isListingPhoto)
        .sort((a, b) => a.photoOrder - b.photoOrder || a.createdAt.localeCompare(b.createdAt));
      const idx = photos.findIndex((p) => p.id === documentId);
      const swapWith = direction === "up" ? idx - 1 : idx + 1;
      if (idx < 0 || swapWith < 0 || swapWith >= photos.length) return data;
      const reordered = [...photos];
      const moved = reordered[idx];
      const other = reordered[swapWith];
      if (!moved || !other) return data;
      reordered[idx] = other;
      reordered[swapWith] = moved;
      const orderById = new Map(reordered.map((p, i) => [p.id, i]));
      return {
        ...data,
        documents: data.documents.map((d) => {
          const order = orderById.get(d.id);
          return order !== undefined ? { ...d, photoOrder: order } : d;
        }),
      };
    });
  },

  async deleteDocument(documentId) {
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let result: LandlordData = emptyLandlordData();
        let failure: unknown;
        try {
          const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
          const store = tx.objectStore(STORE);
          const blobs = tx.objectStore(BLOBS_STORE);
          const req = store.get(KEY);
          req.onsuccess = () => {
            try {
              const current = readLandlordData(req.result as unknown);
              const target = current.documents.find((d) => d.id === documentId);
              let docs = current.documents.filter((d) => d.id !== documentId);
              if (target?.isCover) {
                const nextPhoto = docs
                  .filter(
                    (d) =>
                      d.ownerType === target.ownerType &&
                      d.ownerId === target.ownerId &&
                      d.isListingPhoto,
                  )
                  .sort((a, b) => a.photoOrder - b.photoOrder)[0];
                if (nextPhoto) {
                  docs = docs.map((d) => (d.id === nextPhoto.id ? { ...d, isCover: true } : d));
                }
              }
              result = LandlordDataSchema.parse({ ...current, documents: docs });
              blobs.delete(documentId);
              store.put(result, KEY);
              markChanged(store);
            } catch (error) {
              failure = error;
              tx.abort();
            }
          };
          tx.oncomplete = () => resolve(result);
          tx.onabort = () =>
            reject(
              failure instanceof Error
                ? failure
                : (tx.error ?? new Error("IndexedDB transaction aborted")),
            );
          tx.onerror = () => {
            failure ??= tx.error;
          };
        } catch (error) {
          reject(error instanceof Error ? error : new Error("IndexedDB transaction failed"));
        }
      });
    } finally {
      db.close();
    }
  },

  saveEnergy(propertyId, energy) {
    return run((data) => {
      if (!data.properties.some((p) => p.id === propertyId)) throw new Error("Unknown property");
      return {
        ...data,
        properties: data.properties.map((p) => (p.id === propertyId ? { ...p, energy } : p)),
      };
    });
  },

  addListingPosting(unitId, posting) {
    return run((data) => {
      if (!data.properties.some((p) => p.units.some((u) => u.id === unitId))) {
        throw new Error("Unknown unit");
      }
      return {
        ...data,
        properties: data.properties.map((property) => ({
          ...property,
          units: property.units.map((unit) =>
            unit.id === unitId
              ? { ...unit, listingPostings: [...unit.listingPostings, posting] }
              : unit,
          ),
        })),
      };
    });
  },

  saveEnquiry(enquiry) {
    return run((data) => {
      if (!data.properties.some((p) => p.units.some((u) => u.id === enquiry.unitId))) {
        throw new Error("Unknown unit");
      }
      if (!enquiry.email.trim() && !enquiry.phone.trim()) {
        throw new Error("An email address or a phone number is required");
      }
      const exists = data.enquiries.some((e) => e.id === enquiry.id);
      return {
        ...data,
        enquiries: exists
          ? data.enquiries.map((e) => (e.id === enquiry.id ? enquiry : e))
          : [...data.enquiries, enquiry],
      };
    });
  },

  deleteEnquiry(enquiryId) {
    return run((data) => ({
      ...data,
      enquiries: data.enquiries.filter((e) => e.id !== enquiryId),
      viewings: data.viewings.map((v) => ({
        ...v,
        enquiryIds: v.enquiryIds.filter((id) => id !== enquiryId),
      })),
    }));
  },

  saveViewing(viewing) {
    return run((data) => {
      if (!data.properties.some((p) => p.units.some((u) => u.id === viewing.unitId))) {
        throw new Error("Unknown unit");
      }
      const ids = new Set(
        data.enquiries.filter((e) => e.unitId === viewing.unitId).map((e) => e.id),
      );
      if (viewing.enquiryIds.some((id) => !ids.has(id))) {
        throw new Error("A viewing can only include enquiries for the same unit");
      }
      const linked = new Set(viewing.enquiryIds);
      const exists = data.viewings.some((v) => v.id === viewing.id);
      return {
        ...data,
        viewings: exists
          ? data.viewings.map((v) => (v.id === viewing.id ? viewing : v))
          : [...data.viewings, viewing],
        enquiries: data.enquiries.map((e) =>
          linked.has(e.id) && e.status === "new" ? { ...e, status: "viewingScheduled" } : e,
        ),
      };
    });
  },

  deleteViewing(viewingId) {
    return run((data) => ({
      ...data,
      viewings: data.viewings.filter((v) => v.id !== viewingId),
    }));
  },

  saveUnitDraft(draft) {
    return run((data) => {
      if (!data.properties.some((p) => p.units.some((u) => u.id === draft.unitId))) {
        throw new Error("Unknown unit");
      }
      const rest = data.unitDrafts.filter((d) => d.unitId !== draft.unitId);
      return { ...data, unitDrafts: [...rest, draft] };
    });
  },

  clearUnitDraft(unitId) {
    return run((data) => ({
      ...data,
      unitDrafts: data.unitDrafts.filter((d) => d.unitId !== unitId),
    }));
  },

  submitUnitApplication(application) {
    return run((data) => {
      if (!data.properties.some((p) => p.units.some((u) => u.id === application.unitId))) {
        throw new Error("Unknown unit");
      }
      return {
        ...data,
        applications: [...data.applications, application],
        unitDrafts: data.unitDrafts.filter((d) => d.unitId !== application.unitId),
      };
    });
  },

  setApplicationChosen(applicationId, chosen) {
    return run((data) => ({
      ...data,
      applications: data.applications.map((a) => (a.id === applicationId ? { ...a, chosen } : a)),
    }));
  },

  deleteApplication(applicationId) {
    return run((data) => ({
      ...data,
      applications: data.applications.filter((a) => a.id !== applicationId),
    }));
  },

  saveTenancy(tenancy) {
    return run((data) => {
      if (
        !data.properties.some((property) =>
          property.units.some((unit) => unit.id === tenancy.unitId),
        )
      ) {
        throw new Error("Unknown unit");
      }
      if (tenancy.endDate !== "" && tenancy.endDate < tenancy.startDate) {
        throw new Error("The end date is before the start date");
      }
      const exists = data.tenancies.some((item) => item.id === tenancy.id);
      const next = exists
        ? data.tenancies.map((item) => (item.id === tenancy.id ? tenancy : item))
        : [...data.tenancies, tenancy];
      const candidate = { ...tenancy };
      if (candidate.status === "final") {
        if (candidate.depositKind === "agreed") {
          throw new Error("Resolve the deposit before finalising");
        }
        const conflicts = findTenancyConflicts({ ...data, tenancies: next }, candidate);
        if (conflicts.length > 0) {
          throw new Error("Overlaps " + conflictMessage(conflicts));
        }
      }
      return { ...data, tenancies: next };
    });
  },

  finaliseTenancy(tenancyId) {
    return run((data) => {
      const tenancy = data.tenancies.find((item) => item.id === tenancyId);
      if (!tenancy) throw new Error("Unknown tenancy");
      if (tenancy.depositKind === "agreed")
        throw new Error("Resolve the deposit before finalising");
      const candidate: Tenancy = { ...tenancy, status: "final", listingReview: true };
      const snapshot = tenancy.contractSnapshot ?? buildContractSnapshot(data, candidate);
      const finalised: Tenancy = { ...candidate, contractSnapshot: snapshot };
      const next = data.tenancies.map((item) => (item.id === tenancyId ? finalised : item));
      const conflicts = findTenancyConflicts({ ...data, tenancies: next }, finalised);
      if (conflicts.length > 0) throw new Error("Overlaps " + conflictMessage(conflicts));
      const related = relatedUnitIds(data, tenancy.unitId);
      return {
        ...data,
        tenancies: next,
        properties: data.properties.map((property) => ({
          ...property,
          units: property.units.map((unit) =>
            related.has(unit.id) && unit.listingPostings.length > 0
              ? { ...unit, listingChangedAt: new Date().toISOString() }
              : unit,
          ),
        })),
      };
    });
  },

  endTenancy(tenancyId, endDate) {
    return run((data) => {
      const tenancy = data.tenancies.find((item) => item.id === tenancyId);
      if (!tenancy) throw new Error("Unknown tenancy");
      if (endDate !== "" && endDate < tenancy.startDate)
        throw new Error("The end date is before the start date");
      const ended = { ...tenancy, endDate };
      const next = data.tenancies.map((item) => (item.id === tenancyId ? ended : item));
      if (ended.status === "final") {
        const conflicts = findTenancyConflicts({ ...data, tenancies: next }, ended);
        if (conflicts.length > 0) throw new Error("Overlaps " + conflictMessage(conflicts));
      }
      return { ...data, tenancies: next };
    });
  },

  deleteTenancy(tenancyId) {
    return run((data) => ({
      ...data,
      tenancies: data.tenancies.filter((item) => item.id !== tenancyId),
    }));
  },

  saveCostBill(bill) {
    return run((data) => {
      if (!data.properties.some((property) => property.id === bill.propertyId))
        throw new Error("Unknown property");
      if (bill.periodEnd < bill.periodStart)
        throw new Error("The service period ends before it starts");
      const exists = data.costBills.some((item) => item.id === bill.id);
      return {
        ...data,
        costBills: exists
          ? data.costBills.map((item) => (item.id === bill.id ? bill : item))
          : [...data.costBills, bill],
      };
    });
  },

  deleteCostBill(billId) {
    return run((data) => ({
      ...data,
      costBills: data.costBills.filter((item) => item.id !== billId),
    }));
  },

  deleteListingPosting(unitId, postingId) {
    return run((data) => ({
      ...data,
      properties: data.properties.map((property) => ({
        ...property,
        units: property.units.map((unit) =>
          unit.id === unitId
            ? { ...unit, listingPostings: unit.listingPostings.filter((p) => p.id !== postingId) }
            : unit,
        ),
      })),
    }));
  },
  saveLandlordProfile(profile) {
    const parsed = LandlordProfileSchema.parse(profile);
    return run((data) => ({
      ...data,
      landlordProfile: parsed,
    }));
  },

  generateRetroactiveContractSnapshot(tenancyId) {
    return run((data) => {
      const tenancy = data.tenancies.find((item) => item.id === tenancyId);
      if (!tenancy) throw new Error("Unknown tenancy");
      if (tenancy.status !== "final") throw new Error("Tenancy is not finalised");
      if (tenancy.contractSnapshot !== null) throw new Error("Contract snapshot already exists");
      const snapshot = buildContractSnapshot(data, tenancy, { retroactive: true });
      return {
        ...data,
        tenancies: data.tenancies.map((item) =>
          item.id === tenancyId ? { ...item, contractSnapshot: snapshot } : item,
        ),
      };
    });
  },

  async attachSignedContract(tenancyId, record, blob) {
    const safeRecord = DocumentRecordSchema.parse({
      ...record,
      category: "contract",
      isListingPhoto: false,
      isCover: false,
    });
    const storedBlob = await toStoredBlob(blob);
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let result: LandlordData | undefined;
        let failure: unknown;
        const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
        const store = tx.objectStore(STORE);
        const blobStore = tx.objectStore(BLOBS_STORE);
        const getReq = store.get(KEY);
        getReq.onsuccess = () => {
          try {
            const current = readLandlordData(getReq.result as unknown);
            const tenancy = current.tenancies.find((t) => t.id === tenancyId);
            if (!tenancy) throw new Error("Unknown tenancy");
            const oldDocId = tenancy.signedContractDocumentId;
            if (oldDocId && oldDocId !== safeRecord.id) {
              blobStore.delete(oldDocId);
            }
            blobStore.put(storedBlob, safeRecord.id);
            const docs = current.documents.filter(
              (d) => d.id !== oldDocId && d.id !== safeRecord.id,
            );
            const next = LandlordDataSchema.parse({
              ...current,
              documents: [...docs, safeRecord],
              tenancies: current.tenancies.map((t) =>
                t.id === tenancyId ? { ...t, signedContractDocumentId: safeRecord.id } : t,
              ),
            });
            result = next;
            store.put(next, KEY);
            markChanged(store);
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
        getReq.onerror = () => {
          failure = getReq.error;
          tx.abort();
        };
        tx.oncomplete = () => {
          if (result) resolve(result);
          else reject(new Error("IndexedDB transaction produced no data"));
        };
        tx.onabort = () =>
          reject(
            failure instanceof Error
              ? failure
              : (tx.error ?? new Error("IndexedDB transaction aborted")),
          );
      });
    } finally {
      db.close();
    }
  },

  async removeSignedContract(tenancyId) {
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let result: LandlordData | undefined;
        let failure: unknown;
        const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
        const store = tx.objectStore(STORE);
        const blobStore = tx.objectStore(BLOBS_STORE);
        const getReq = store.get(KEY);
        getReq.onsuccess = () => {
          try {
            const current = readLandlordData(getReq.result as unknown);
            const tenancy = current.tenancies.find((t) => t.id === tenancyId);
            if (!tenancy) throw new Error("Unknown tenancy");
            const oldDocId = tenancy.signedContractDocumentId;
            if (oldDocId) blobStore.delete(oldDocId);
            const next = LandlordDataSchema.parse({
              ...current,
              documents: oldDocId
                ? current.documents.filter((d) => d.id !== oldDocId)
                : current.documents,
              tenancies: current.tenancies.map((t) =>
                t.id === tenancyId ? { ...t, signedContractDocumentId: null } : t,
              ),
            });
            result = next;
            store.put(next, KEY);
            markChanged(store);
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
        getReq.onerror = () => {
          failure = getReq.error;
          tx.abort();
        };
        tx.oncomplete = () => {
          if (result) resolve(result);
          else reject(new Error("IndexedDB transaction produced no data"));
        };
        tx.onabort = () =>
          reject(
            failure instanceof Error
              ? failure
              : (tx.error ?? new Error("IndexedDB transaction aborted")),
          );
      });
    } finally {
      db.close();
    }
  },
  async savePropertyAttachment(attachment, file) {
    const parsed = PropertyAttachmentSchema.parse(attachment);
    const safeRecord = file
      ? DocumentRecordSchema.parse({
          ...file.record,
          category: "contract_attachment",
          isListingPhoto: false,
          isCover: false,
        })
      : null;
    const storedBlob = file ? await toStoredBlob(file.blob) : null;
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let result: LandlordData | undefined;
        let failure: unknown;
        const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
        const store = tx.objectStore(STORE);
        const blobStore = tx.objectStore(BLOBS_STORE);
        const getReq = store.get(KEY);
        getReq.onsuccess = () => {
          try {
            const current = readLandlordData(getReq.result as unknown);
            if (!current.properties.some((p) => p.id === parsed.propertyId)) {
              throw new Error("Unknown property");
            }
            const existing = current.propertyAttachments.find((a) => a.id === parsed.id);
            let docs = current.documents;
            let nextDocId = parsed.documentId;
            if (safeRecord && storedBlob) {
              if (existing?.documentId && existing.documentId !== safeRecord.id) {
                blobStore.delete(existing.documentId);
                docs = docs.filter((d) => d.id !== existing.documentId);
              }
              blobStore.put(storedBlob, safeRecord.id);
              docs = [...docs.filter((d) => d.id !== safeRecord.id), safeRecord];
              nextDocId = safeRecord.id;
            }
            const finalAtt: PropertyAttachment = { ...parsed, documentId: nextDocId };
            const others = current.propertyAttachments.filter((a) => a.id !== finalAtt.id);
            const next = LandlordDataSchema.parse({
              ...current,
              documents: docs,
              propertyAttachments: [...others, finalAtt],
            });
            result = next;
            store.put(next, KEY);
            markChanged(store);
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
        getReq.onerror = () => {
          failure = getReq.error;
          tx.abort();
        };
        tx.oncomplete = () => {
          if (result) resolve(result);
          else reject(new Error("IndexedDB transaction produced no data"));
        };
        tx.onabort = () =>
          reject(
            failure instanceof Error
              ? failure
              : (tx.error ?? new Error("IndexedDB transaction aborted")),
          );
      });
    } finally {
      db.close();
    }
  },

  async deletePropertyAttachment(attachmentId) {
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let result: LandlordData | undefined;
        let failure: unknown;
        const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
        const store = tx.objectStore(STORE);
        const blobStore = tx.objectStore(BLOBS_STORE);
        const getReq = store.get(KEY);
        getReq.onsuccess = () => {
          try {
            const current = readLandlordData(getReq.result as unknown);
            const existing = current.propertyAttachments.find((a) => a.id === attachmentId);
            if (existing?.documentId) blobStore.delete(existing.documentId);
            const next = LandlordDataSchema.parse({
              ...current,
              documents: existing?.documentId
                ? current.documents.filter((d) => d.id !== existing.documentId)
                : current.documents,
              propertyAttachments: current.propertyAttachments.filter((a) => a.id !== attachmentId),
            });
            result = next;
            store.put(next, KEY);
            markChanged(store);
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
        getReq.onerror = () => {
          failure = getReq.error;
          tx.abort();
        };
        tx.oncomplete = () => {
          if (result) resolve(result);
          else reject(new Error("IndexedDB transaction produced no data"));
        };
        tx.onabort = () =>
          reject(
            failure instanceof Error
              ? failure
              : (tx.error ?? new Error("IndexedDB transaction aborted")),
          );
      });
    } finally {
      db.close();
    }
  },

  async saveInventoryItem(item, photo) {
    const parsed = InventoryItemSchema.parse(item);
    const safeRecord = photo
      ? DocumentRecordSchema.parse({
          ...photo.record,
          category: "inventory",
          isListingPhoto: false,
          isCover: false,
        })
      : null;
    const storedBlob = photo ? await toStoredBlob(photo.blob) : null;
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let result: LandlordData | undefined;
        let failure: unknown;
        const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
        const store = tx.objectStore(STORE);
        const blobStore = tx.objectStore(BLOBS_STORE);
        const getReq = store.get(KEY);
        getReq.onsuccess = () => {
          try {
            const current = readLandlordData(getReq.result as unknown);
            if (!current.properties.some((p) => p.id === parsed.propertyId)) {
              throw new Error("Unknown property");
            }
            const existing = current.inventoryItems.find((i) => i.id === parsed.id);
            let docs = current.documents;
            let nextPhotoId = parsed.photoDocumentId;
            if (safeRecord && storedBlob) {
              if (existing?.photoDocumentId && existing.photoDocumentId !== safeRecord.id) {
                blobStore.delete(existing.photoDocumentId);
                docs = docs.filter((d) => d.id !== existing.photoDocumentId);
              }
              blobStore.put(storedBlob, safeRecord.id);
              docs = [...docs.filter((d) => d.id !== safeRecord.id), safeRecord];
              nextPhotoId = safeRecord.id;
            }
            const finalItem: InventoryItem = { ...parsed, photoDocumentId: nextPhotoId };
            const others = current.inventoryItems.filter((i) => i.id !== finalItem.id);
            const next = LandlordDataSchema.parse({
              ...current,
              documents: docs,
              inventoryItems: [...others, finalItem],
            });
            result = next;
            store.put(next, KEY);
            markChanged(store);
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
        getReq.onerror = () => {
          failure = getReq.error;
          tx.abort();
        };
        tx.oncomplete = () => {
          if (result) resolve(result);
          else reject(new Error("IndexedDB transaction produced no data"));
        };
        tx.onabort = () =>
          reject(
            failure instanceof Error
              ? failure
              : (tx.error ?? new Error("IndexedDB transaction aborted")),
          );
      });
    } finally {
      db.close();
    }
  },

  async deleteInventoryItem(itemId) {
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let result: LandlordData | undefined;
        let failure: unknown;
        const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
        const store = tx.objectStore(STORE);
        const blobStore = tx.objectStore(BLOBS_STORE);
        const getReq = store.get(KEY);
        getReq.onsuccess = () => {
          try {
            const current = readLandlordData(getReq.result as unknown);
            const existing = current.inventoryItems.find((i) => i.id === itemId);
            if (existing?.photoDocumentId) blobStore.delete(existing.photoDocumentId);
            const next = LandlordDataSchema.parse({
              ...current,
              documents: existing?.photoDocumentId
                ? current.documents.filter((d) => d.id !== existing.photoDocumentId)
                : current.documents,
              inventoryItems: current.inventoryItems.filter((i) => i.id !== itemId),
            });
            result = next;
            store.put(next, KEY);
            markChanged(store);
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
        getReq.onerror = () => {
          failure = getReq.error;
          tx.abort();
        };
        tx.oncomplete = () => {
          if (result) resolve(result);
          else reject(new Error("IndexedDB transaction produced no data"));
        };
        tx.onabort = () =>
          reject(
            failure instanceof Error
              ? failure
              : (tx.error ?? new Error("IndexedDB transaction aborted")),
          );
      });
    } finally {
      db.close();
    }
  },

  setTenancyAttachments(tenancyId, selections) {
    return run((data) => {
      const tenancy = data.tenancies.find((t) => t.id === tenancyId);
      if (!tenancy) throw new Error("Unknown tenancy");
      if (tenancy.status === "final")
        throw new Error("Finalised tenancy cannot change attachments");
      return {
        ...data,
        tenancies: data.tenancies.map((t) =>
          t.id === tenancyId ? { ...t, selectedAttachments: selections } : t,
        ),
      };
    });
  },
  saveHandoverProtocol(protocol) {
    const parsed = HandoverProtocolSchema.parse(protocol);
    return run((data) => {
      if (!data.tenancies.some((t) => t.id === parsed.tenancyId)) {
        throw new Error("Unknown tenancy");
      }
      const conflict = data.handoverProtocols.find(
        (p) => p.tenancyId === parsed.tenancyId && p.kind === parsed.kind && p.id !== parsed.id,
      );
      if (conflict) {
        throw new Error("A protocol of this type already exists for this tenancy");
      }
      const others = data.handoverProtocols.filter((p) => p.id !== parsed.id);
      return {
        ...data,
        handoverProtocols: [...others, parsed],
      };
    });
  },

  async addHandoverPhoto(protocolId, record, blob) {
    const safeRecord = DocumentRecordSchema.parse({
      ...record,
      category: "photo",
      isListingPhoto: false,
      isCover: false,
    });
    const storedBlob = await toStoredBlob(blob);
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let result: LandlordData | undefined;
        let failure: unknown;
        const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
        const store = tx.objectStore(STORE);
        const blobStore = tx.objectStore(BLOBS_STORE);
        const getReq = store.get(KEY);
        getReq.onsuccess = () => {
          try {
            const current = readLandlordData(getReq.result as unknown);
            const protocol = current.handoverProtocols.find((p) => p.id === protocolId);
            if (!protocol) throw new Error("Unknown handover protocol");
            blobStore.put(storedBlob, safeRecord.id);
            const docs = [...current.documents.filter((d) => d.id !== safeRecord.id), safeRecord];
            const next = LandlordDataSchema.parse({
              ...current,
              documents: docs,
              handoverProtocols: current.handoverProtocols.map((p) =>
                p.id === protocolId
                  ? { ...p, photoDocumentIds: [...p.photoDocumentIds, safeRecord.id] }
                  : p,
              ),
            });
            result = next;
            store.put(next, KEY);
            markChanged(store);
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
        getReq.onerror = () => {
          failure = getReq.error;
          tx.abort();
        };
        tx.oncomplete = () => {
          if (result) resolve(result);
          else reject(new Error("IndexedDB transaction produced no data"));
        };
        tx.onabort = () =>
          reject(
            failure instanceof Error
              ? failure
              : (tx.error ?? new Error("IndexedDB transaction aborted")),
          );
      });
    } finally {
      db.close();
    }
  },

  async removeHandoverPhoto(protocolId, documentId) {
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let result: LandlordData | undefined;
        let failure: unknown;
        const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
        const store = tx.objectStore(STORE);
        const blobStore = tx.objectStore(BLOBS_STORE);
        const getReq = store.get(KEY);
        getReq.onsuccess = () => {
          try {
            const current = readLandlordData(getReq.result as unknown);
            blobStore.delete(documentId);
            const next = LandlordDataSchema.parse({
              ...current,
              documents: current.documents.filter((d) => d.id !== documentId),
              handoverProtocols: current.handoverProtocols.map((p) =>
                p.id === protocolId
                  ? { ...p, photoDocumentIds: p.photoDocumentIds.filter((id) => id !== documentId) }
                  : p,
              ),
            });
            result = next;
            store.put(next, KEY);
            markChanged(store);
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
        getReq.onerror = () => {
          failure = getReq.error;
          tx.abort();
        };
        tx.oncomplete = () => {
          if (result) resolve(result);
          else reject(new Error("IndexedDB transaction produced no data"));
        };
        tx.onabort = () =>
          reject(
            failure instanceof Error
              ? failure
              : (tx.error ?? new Error("IndexedDB transaction aborted")),
          );
      });
    } finally {
      db.close();
    }
  },

  async deleteHandoverProtocol(protocolId) {
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let result: LandlordData | undefined;
        let failure: unknown;
        const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
        const store = tx.objectStore(STORE);
        const blobStore = tx.objectStore(BLOBS_STORE);
        const getReq = store.get(KEY);
        getReq.onsuccess = () => {
          try {
            const current = readLandlordData(getReq.result as unknown);
            const existing = current.handoverProtocols.find((p) => p.id === protocolId);
            const removedIds = new Set(existing?.photoDocumentIds ?? []);
            for (const docId of removedIds) blobStore.delete(docId);
            const next = LandlordDataSchema.parse({
              ...current,
              documents: current.documents.filter((d) => !removedIds.has(d.id)),
              handoverProtocols: current.handoverProtocols.filter((p) => p.id !== protocolId),
            });
            result = next;
            store.put(next, KEY);
            markChanged(store);
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
        getReq.onerror = () => {
          failure = getReq.error;
          tx.abort();
        };
        tx.oncomplete = () => {
          if (result) resolve(result);
          else reject(new Error("IndexedDB transaction produced no data"));
        };
        tx.onabort = () =>
          reject(
            failure instanceof Error
              ? failure
              : (tx.error ?? new Error("IndexedDB transaction aborted")),
          );
      });
    } finally {
      db.close();
    }
  },
};

const META_KEY = "backup-meta";

/** APF-20: when the landlord data last changed and when it was last backed up. */
export interface BackupMeta {
  lastChangeAt: string | null;
  lastBackupAt: string | null;
}

function readMeta(raw: unknown): BackupMeta {
  const rec = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    lastChangeAt: typeof rec.lastChangeAt === "string" ? rec.lastChangeAt : null,
    lastBackupAt: typeof rec.lastBackupAt === "string" ? rec.lastBackupAt : null,
  };
}

/** Records that landlord data changed, inside the same transaction as the change. */
function markChanged(store: IDBObjectStore): void {
  const req = store.get(META_KEY);
  req.onsuccess = () => {
    store.put(
      { ...readMeta(req.result as unknown), lastChangeAt: new Date().toISOString() },
      META_KEY,
    );
  };
}

export interface BackupStorage {
  readBackupMeta(): Promise<BackupMeta>;
  /** Records a successful backup download. Data is untouched. */
  markBackedUp(at: string): Promise<BackupMeta>;
  /** Landlord data and every document blob, read in one transaction. */
  exportSnapshot(): Promise<{ data: LandlordData; blobs: Map<string, Blob> }>;
  /** Replaces all landlord data and blobs in one transaction. Throws without changing anything on failure. */
  replaceAll(data: LandlordData, blobs: Map<string, Blob>): Promise<LandlordData>;
}

export const backupStorage: BackupStorage = {
  async readBackupMeta() {
    const db = await openDatabase();
    try {
      return await new Promise<BackupMeta>((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(META_KEY);
        req.onsuccess = () => resolve(readMeta(req.result as unknown));
        req.onerror = () => reject(req.error ?? new Error("Could not read backup status"));
      });
    } finally {
      db.close();
    }
  },

  async markBackedUp(at) {
    const db = await openDatabase();
    try {
      return await new Promise<BackupMeta>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        let next: BackupMeta = { lastChangeAt: null, lastBackupAt: at };
        const req = store.get(META_KEY);
        req.onsuccess = () => {
          next = { ...readMeta(req.result as unknown), lastBackupAt: at };
          store.put(next, META_KEY);
        };
        tx.oncomplete = () => resolve(next);
        tx.onabort = () => reject(tx.error ?? new Error("Could not record the backup"));
      });
    } finally {
      db.close();
    }
  },

  async exportSnapshot() {
    const db = await openDatabase();
    try {
      return await new Promise<{ data: LandlordData; blobs: Map<string, Blob> }>(
        (resolve, reject) => {
          const tx = db.transaction([STORE, BLOBS_STORE], "readonly");
          const dataReq = tx.objectStore(STORE).get(KEY);
          const blobs = tx.objectStore(BLOBS_STORE);
          const keysReq = blobs.getAllKeys();
          const valuesReq = blobs.getAll();
          tx.oncomplete = () => {
            try {
              const data = readLandlordData(dataReq.result as unknown);
              const map = new Map<string, Blob>();
              keysReq.result.forEach((key, index) => {
                const blob = fromStoredBlob(valuesReq.result[index] as unknown);
                if (blob) map.set(String(key), blob);
              });
              resolve({ data, blobs: map });
            } catch (error) {
              reject(error instanceof Error ? error : new Error("Could not read landlord data"));
            }
          };
          tx.onerror = () => reject(tx.error ?? new Error("Could not read landlord data"));
          tx.onabort = () => reject(tx.error ?? new Error("Could not read landlord data"));
        },
      );
    } finally {
      db.close();
    }
  },

  async replaceAll(data, blobs) {
    const validated = LandlordDataSchema.parse(data);
    const stored = new Map<string, Blob | { bytes: ArrayBuffer; type: string }>();
    for (const [id, blob] of blobs) stored.set(id, await toStoredBlob(blob));
    const db = await openDatabase();
    try {
      return await new Promise<LandlordData>((resolve, reject) => {
        let failure: unknown;
        try {
          const tx = db.transaction([STORE, BLOBS_STORE], "readwrite");
          const store = tx.objectStore(STORE);
          const blobStore = tx.objectStore(BLOBS_STORE);
          blobStore.clear();
          for (const [id, value] of stored) blobStore.put(value, id);
          store.put(validated, KEY);
          markChanged(store);
          tx.oncomplete = () => resolve(validated);
          tx.onabort = () =>
            reject(
              failure instanceof Error
                ? failure
                : (tx.error ?? new Error("IndexedDB transaction aborted")),
            );
          tx.onerror = () => {
            failure ??= tx.error;
          };
        } catch (error) {
          reject(error instanceof Error ? error : new Error("IndexedDB transaction failed"));
        }
      });
    } finally {
      db.close();
    }
  },
};
