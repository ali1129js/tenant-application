import { emptyLandlordData, LandlordDataSchema, readLandlordData } from "./schema";
import { newId } from "./schema";
import type {
  DocumentOwnerType,
  DocumentRecord,
  LandlordData,
  Property,
  PropertyFields,
  Unit,
  UnitFileFields,
  UnitInput,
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
              ? { ...property, ...fields, units: property.units }
              : property,
          ),
        };
      }
      const created: Property = { ...fields, units: [] };
      return { ...data, properties: [...data.properties, created] };
    });
  },

  saveUnit(propertyId, unit) {
    return run((data) => {
      if (!data.properties.some((property) => property.id === propertyId)) {
        throw new Error("Unknown property");
      }
      return {
        ...data,
        properties: data.properties.map((property) => {
          if (property.id !== propertyId) return property;
          const exists = property.units.some((other) => other.id === unit.id);
          return {
            ...property,
            units: exists
              ? property.units.map((other) =>
                  other.id === unit.id ? mergeUnitEdit(other, unit) : other,
                )
              : [...property.units, unit],
          };
        }),
      };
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
          units: property.units.map((unit) => (unit.id === unitId ? { ...unit, ...fields } : unit)),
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
};
