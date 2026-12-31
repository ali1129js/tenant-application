import { conflictingFinalisedTenancies } from "./occupancy";
import { z } from "zod";
import {
  DRAFT_KEY,
  DRAFT_STORAGE_VERSION,
  migrateDraft,
  type SavedDraft,
} from "../lib/draft-storage";
import { backupStorage, type BackupMeta, type BackupStorage } from "./db";
import { validateDocumentFile } from "./files";
import { readLandlordData, type LandlordData } from "./schema";

/** APF-20: versioned backup of the landlord area plus the standalone tenant draft. */
export const BACKUP_FORMAT = "tenant-application-backup";
export const BACKUP_VERSION = 1;

export interface BackupFileEntry {
  id: string;
  mimeType: string;
  base64: string;
}

export interface BackupPayload {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: string;
  landlord: LandlordData;
  files: BackupFileEntry[];
  tenantDraft: SavedDraft | null;
}

export interface BackupFile extends BackupPayload {
  checksum: string;
}

export interface BackupCounts {
  properties: number;
  units: number;
  documents: number;
  files: number;
  tenantDraft: boolean;
}

export type BackupProblem =
  | "not-json"
  | "not-backup"
  | "newer-version"
  | "invalid"
  | "checksum"
  | "file-content"
  | "broken-reference"
  | "conflicting-tenancies";

export type BackupCheck =
  | {
      ok: true;
      backup: BackupFile;
      data: LandlordData;
      blobs: Map<string, Blob>;
      counts: BackupCounts;
      migratedFrom: number | null;
    }
  | { ok: false; problem: BackupProblem };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** JSON with sorted object keys, so the checksum does not depend on key order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (isRecord(value)) {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return (
      "{" + keys.map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}"
    );
  }
  return JSON.stringify(value) ?? "null";
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0) return null;
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** Local calendar date for the file name, which contains only the app name and the date. */
export function backupFileName(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `tenant-application-backup-${y}-${m}-${d}.json`;
}

function readStoredDraft(): SavedDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw === null) return null;
    return migrateDraft(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

/** The raw stored draft, or null when there is none. */
export function readRawDraft(): string | null {
  try {
    return localStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
}

export async function createBackup(
  storage: BackupStorage = backupStorage,
  now: Date = new Date(),
): Promise<BackupFile> {
  const { data, blobs } = await storage.exportSnapshot();
  const files: BackupFileEntry[] = [];
  for (const doc of data.documents) {
    const blob = blobs.get(doc.id);
    if (!blob) throw new Error("A document file is missing");
    files.push({
      id: doc.id,
      mimeType: doc.mimeType,
      base64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())),
    });
  }
  const payload: BackupPayload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now.toISOString(),
    landlord: data,
    files,
    tenantDraft: readStoredDraft(),
  };
  return { ...payload, checksum: await sha256Hex(canonicalJson(payload)) };
}

export function serializeBackup(backup: BackupFile): string {
  return JSON.stringify(backup, null, 2);
}

const EnvelopeSchema = z.looseObject({
  format: z.literal(BACKUP_FORMAT),
  version: z.number().int().positive(),
  createdAt: z.string().min(1),
  landlord: z.unknown(),
  files: z.array(
    z.looseObject({ id: z.string().min(1), mimeType: z.string(), base64: z.string() }),
  ),
  tenantDraft: z.unknown(),
  checksum: z.string().regex(/^[0-9a-f]{64}$/),
});

/** Checks links between records: every document belongs to an existing property or unit. */
export function brokenReferences(data: LandlordData): string[] {
  const properties = new Set(data.properties.map((p) => p.id));
  const units = new Set(data.properties.flatMap((p) => p.units.map((u) => u.id)));
  const docs = new Set(data.documents.map((d) => d.id));
  const brokenDocs = data.documents
    .filter((d) =>
      d.ownerType === "property" ? !properties.has(d.ownerId) : !units.has(d.ownerId),
    )
    .map((d) => d.id);
  const brokenSigned = data.tenancies
    .filter((t) => t.signedContractDocumentId !== null && !docs.has(t.signedContractDocumentId))
    .map((t) => t.signedContractDocumentId as string);
  const brokenAtts = data.propertyAttachments
    .filter((a) => a.documentId !== null && !docs.has(a.documentId))
    .map((a) => a.documentId as string);
  const brokenInv = data.inventoryItems
    .filter((i) => i.photoDocumentId !== null && !docs.has(i.photoDocumentId))
    .map((i) => i.photoDocumentId as string);
  const brokenProtoPhotos = data.handoverProtocols.flatMap((p) =>
    p.photoDocumentIds.filter((docId) => !docs.has(docId)),
  );
  return [...brokenDocs, ...brokenSigned, ...brokenAtts, ...brokenInv, ...brokenProtoPhotos];
}

/**
 * Validates a backup file completely: JSON, format, version, checksum, landlord data (migrating
 * older landlord versions), every file's content and type, and links between records.
 */
export async function checkBackupText(text: string): Promise<BackupCheck> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, problem: "not-json" };
  }
  if (!isRecord(json) || json.format !== BACKUP_FORMAT) return { ok: false, problem: "not-backup" };
  if (typeof json.version === "number" && json.version > BACKUP_VERSION) {
    return { ok: false, problem: "newer-version" };
  }
  const envelope = EnvelopeSchema.safeParse(json);
  if (!envelope.success || envelope.data.version < 1) return { ok: false, problem: "invalid" };
  const { checksum, ...payload } = json as Record<string, unknown> & { checksum: string };
  if ((await sha256Hex(canonicalJson(payload))) !== checksum) {
    return { ok: false, problem: "checksum" };
  }
  let data: LandlordData;
  try {
    data = readLandlordData(envelope.data.landlord);
  } catch {
    return { ok: false, problem: "invalid" };
  }
  let tenantDraft: SavedDraft | null = null;
  if (envelope.data.tenantDraft !== null && envelope.data.tenantDraft !== undefined) {
    tenantDraft = migrateDraft(envelope.data.tenantDraft);
    if (!tenantDraft) return { ok: false, problem: "invalid" };
  }
  if (brokenReferences(data).length > 0) return { ok: false, problem: "broken-reference" };
  if (conflictingFinalisedTenancies(data).length > 0)
    return { ok: false, problem: "conflicting-tenancies" };

  const blobs = new Map<string, Blob>();
  const docs = new Map(data.documents.map((d) => [d.id, d]));
  for (const entry of envelope.data.files) {
    const doc = docs.get(entry.id);
    if (!doc || blobs.has(entry.id)) return { ok: false, problem: "broken-reference" };
    const bytes = base64ToBytes(entry.base64);
    if (!bytes || bytes.length !== doc.sizeBytes || entry.mimeType !== doc.mimeType) {
      return { ok: false, problem: "file-content" };
    }
    const file = new File([bytes as BlobPart], doc.name, { type: doc.mimeType });
    const valid = await validateDocumentFile(file);
    if (!valid.ok || valid.mimeType !== doc.mimeType) return { ok: false, problem: "file-content" };
    blobs.set(entry.id, new Blob([bytes as BlobPart], { type: doc.mimeType }));
  }
  if (blobs.size !== data.documents.length) return { ok: false, problem: "broken-reference" };

  const landlordVersion = isRecord(envelope.data.landlord) ? envelope.data.landlord.version : null;
  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      version: envelope.data.version,
      createdAt: envelope.data.createdAt,
      landlord: data,
      files: envelope.data.files,
      tenantDraft,
      checksum,
    },
    data,
    blobs,
    counts: {
      properties: data.properties.length,
      units: data.properties.reduce((sum, p) => sum + p.units.length, 0),
      documents: data.documents.length,
      files: blobs.size,
      tenantDraft: tenantDraft !== null,
    },
    migratedFrom:
      typeof landlordVersion === "number" && landlordVersion < data.version
        ? landlordVersion
        : null,
  };
}

export type DraftRestore = "none" | "restored" | "same" | "conflict" | "failed";

export interface RestoreResult {
  data: LandlordData;
  draft: DraftRestore;
}

function sameDraft(a: SavedDraft, b: SavedDraft): boolean {
  return canonicalJson(a.data) === canonicalJson(b.data);
}

/**
 * Restores a checked backup. Landlord data and files are replaced in one transaction; on failure
 * nothing changes. The tenant draft is written only when there is no different local draft.
 */
export async function restoreBackup(
  checked: Extract<BackupCheck, { ok: true }>,
  storage: BackupStorage = backupStorage,
): Promise<RestoreResult> {
  const data = await storage.replaceAll(checked.data, checked.blobs);
  const incoming = checked.backup.tenantDraft;
  if (!incoming) return { data, draft: "none" };
  const raw = readRawDraft();
  if (raw !== null) {
    let local: SavedDraft | null;
    try {
      local = migrateDraft(JSON.parse(raw) as unknown);
    } catch {
      local = null;
    }
    // An unreadable local draft is kept too, because it may still be recoverable by hand.
    if (!local) return { data, draft: "conflict" };
    if (sameDraft(local, incoming)) return { data, draft: "same" };
    return { data, draft: "conflict" };
  }
  try {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        version: DRAFT_STORAGE_VERSION,
        data: incoming.data,
        savedAt: incoming.savedAt,
      }),
    );
    return { data, draft: "restored" };
  } catch {
    return { data, draft: "failed" };
  }
}

export function hasLandlordData(data: LandlordData): boolean {
  return data.properties.length > 0 || data.documents.length > 0;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export type Reminder = "none" | "never-backed-up" | "overdue";

/** Reminds when there are changes and no backup, or changes at least seven days after the last backup. */
export function backupReminder(
  meta: BackupMeta,
  hasData: boolean,
  now: Date = new Date(),
): Reminder {
  if (!hasData || meta.lastChangeAt === null) return "none";
  const changed = Date.parse(meta.lastChangeAt);
  if (meta.lastBackupAt === null) return "never-backed-up";
  const backedUp = Date.parse(meta.lastBackupAt);
  if (changed <= backedUp) return "none";
  return now.getTime() - backedUp >= 7 * DAY_MS ? "overdue" : "none";
}

export interface StorageStatus {
  usageBytes: number | null;
  quotaBytes: number | null;
  persisted: boolean | null;
}

export async function readStorageStatus(): Promise<StorageStatus> {
  const status: StorageStatus = { usageBytes: null, quotaBytes: null, persisted: null };
  try {
    if (navigator.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      status.usageBytes = estimate.usage ?? null;
      status.quotaBytes = estimate.quota ?? null;
    }
    if (navigator.storage?.persisted) status.persisted = await navigator.storage.persisted();
  } catch {
    // Storage information is optional.
  }
  return status;
}

/** Asks the browser for persistent storage. Returns false when denied or unsupported. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export function downloadText(text: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
