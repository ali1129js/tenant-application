import { emptyLandlordData, LandlordDataSchema, readLandlordData } from "./schema";
import { newId } from "./schema";
import type {
  LandlordData,
  Property,
  PropertyFields,
  Unit,
  UnitFileFields,
  UnitInput,
} from "./schema";

/** Separate from the tenant drafts in localStorage, which this module never touches. */
export const LANDLORD_DB_NAME = "tenant-application-landlord";
export const LANDLORD_DB_VERSION = 1;
const STORE = "workspace";
const KEY = "current";

export interface LandlordRepository {
  load(): Promise<LandlordData>;
  saveProperty(fields: PropertyFields): Promise<LandlordData>;
  saveUnit(propertyId: string, unit: UnitInput): Promise<LandlordData>;
  saveUnitFile(unitId: string, fields: UnitFileFields): Promise<LandlordData>;
  duplicateUnit(unitId: string, copyLabel: string): Promise<LandlordData>;
  setUnitArchived(unitId: string, archived: boolean): Promise<LandlordData>;
  loadExample(example: LandlordData): Promise<LandlordData>;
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
};
