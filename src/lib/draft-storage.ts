import { z } from "zod";
import { EMPTY_ADDRESS } from "../form/address";
import { EMPTY_DRAFT, type ApplicationDraft } from "../form/application";

export const DRAFT_STORAGE_VERSION = 2;
export const DRAFT_KEY = "tenant-application.draft.v1";

/** What is stored: a version, the answers as typed, and when they were saved. */
export interface SavedDraft {
  version: typeof DRAFT_STORAGE_VERSION;
  data: ApplicationDraft;
  savedAt: string;
}

const AddressDataSchema = z.object({
  street: z.string(),
  houseNumber: z.string(),
  postalCode: z.string(),
  city: z.string(),
});

const DataV1Schema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  email: z.string(),
  phone: z.string(),
  incomeBracket: z.string(),
});

/** Version 2 (APF-14) adds the four address fields. The storage key stays the same. */
export const DraftV2Schema = z.object({
  version: z.literal(2),
  data: DataV1Schema.extend(AddressDataSchema.shape),
  savedAt: z.string().min(1),
});

/** Version 1: the five fields before the address existed. */
export const DraftV1Schema = z.object({
  version: z.literal(1),
  data: DataV1Schema,
  savedAt: z.string().min(1),
});

/** Version 0 stored the income choice under `income`. Version 1 calls it `incomeBracket`. */
export const DraftV0Schema = z.object({
  version: z.literal(0),
  data: z.object({
    firstName: z.string(),
    lastName: z.string(),
    email: z.string(),
    phone: z.string(),
    income: z.string(),
  }),
  savedAt: z.string().min(1),
});

/** Turn any known older shape into the current one. Returns null for unknown versions or shapes. */
export function migrateDraft(json: unknown): SavedDraft | null {
  const current = DraftV2Schema.safeParse(json);
  if (current.success) return current.data;
  // Older drafts get empty address fields. Nothing the visitor typed is dropped.
  const v1 = DraftV1Schema.safeParse(json);
  if (v1.success) {
    return {
      version: DRAFT_STORAGE_VERSION,
      data: { ...v1.data.data, ...EMPTY_ADDRESS },
      savedAt: v1.data.savedAt,
    };
  }
  const v0 = DraftV0Schema.safeParse(json);
  if (v0.success) {
    const { income, ...rest } = v0.data.data;
    return {
      version: DRAFT_STORAGE_VERSION,
      data: { ...rest, incomeBracket: income, ...EMPTY_ADDRESS },
      savedAt: v0.data.savedAt,
    };
  }
  return null;
}

export type LoadedDraft =
  | { status: "empty"; draft: ApplicationDraft }
  | { status: "restored"; draft: ApplicationDraft; savedAt: string }
  /** The stored value could not be used. It was copied to `backupKey` and is still in place. */
  | { status: "kept"; draft: ApplicationDraft; backupKey: string | null };

/** Copy an unusable value to a timestamped key. The original is never deleted. */
export function backupDraft(raw: string, stamp: number = Date.now()): string | null {
  const key = `${DRAFT_KEY}.backup.${stamp}`;
  try {
    localStorage.setItem(key, raw);
    return key;
  } catch {
    return null;
  }
}

/**
 * Load the saved draft. Reading never writes on a first visit. An unreadable or unknown value is
 * backed up and left in place, and the form starts empty.
 */
export function loadDraft(): LoadedDraft {
  const empty: LoadedDraft = { status: "empty", draft: EMPTY_DRAFT };
  let raw: string | null;
  try {
    raw = localStorage.getItem(DRAFT_KEY);
  } catch {
    return empty;
  }
  if (raw === null) return empty;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { status: "kept", draft: EMPTY_DRAFT, backupKey: backupDraft(raw) };
  }
  const saved = migrateDraft(json);
  if (!saved) return { status: "kept", draft: EMPTY_DRAFT, backupKey: backupDraft(raw) };
  return { status: "restored", draft: saved.data, savedAt: saved.savedAt };
}

/** Save the draft. Returns false when storage is blocked or full. */
export function saveDraft(draft: ApplicationDraft, now: Date = new Date()): boolean {
  const value: SavedDraft = {
    version: DRAFT_STORAGE_VERSION,
    data: draft,
    savedAt: now.toISOString(),
  };
  try {
    const existing = localStorage.getItem(DRAFT_KEY);
    // A value this app cannot read is kept under a backup key before it is replaced.
    if (existing !== null) {
      let usable = false;
      try {
        usable = migrateDraft(JSON.parse(existing) as unknown) !== null;
      } catch {
        usable = false;
      }
      if (!usable) backupDraft(existing, now.getTime());
    }
    localStorage.setItem(DRAFT_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Delete the draft, on purpose and only when the user asked. Backups stay. */
export function clearDraft(): void {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // nothing to clear
  }
}
