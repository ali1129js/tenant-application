import { emptyLandlordData, LandlordDataSchema, readLandlordData } from "./schema";
import type { LandlordData, Property, PropertyFields, Unit } from "./schema";

/** Separate from the tenant drafts in localStorage, which this module never touches. */
export const LANDLORD_DB_NAME = "tenant-application-landlord";
export const LANDLORD_DB_VERSION = 1;
const STORE = "workspace";
const KEY = "current";

export interface LandlordRepository {
  load(): Promise<LandlordData>;
  saveProperty(fields: PropertyFields): Promise<LandlordData>;
  saveUnit(propertyId: string, unit: Unit): Promise<LandlordData>;
  loadExample(example: LandlordData): Promise<LandlordData>;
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
async function run(change?: (data: LandlordData) => LandlordData): Promise<LandlordData> {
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
                  other.id === unit.id ? { ...other, ...unit } : other,
                )
              : [...property.units, unit],
          };
        }),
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
