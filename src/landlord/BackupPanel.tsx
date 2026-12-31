import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { useI18n } from "../i18n/useI18n";
import { backupStorage, type BackupMeta, type BackupStorage } from "./db";
import {
  backupFileName,
  backupReminder,
  checkBackupText,
  createBackup,
  downloadText,
  hasLandlordData,
  readStorageStatus,
  requestPersistentStorage,
  restoreBackup,
  serializeBackup,
  type BackupCheck,
  type BackupProblem,
  type DraftRestore,
  type StorageStatus,
} from "./backup";
import type { LandlordData } from "./schema";
import { formatFileSize } from "./files";
import { FormField } from "../components/FormField";

type Checked = Extract<BackupCheck, { ok: true }>;

const DRAFT_MESSAGE: Record<DraftRestore, string> = {
  none: "backup.draft.none",
  restored: "backup.draft.restored",
  same: "backup.draft.same",
  conflict: "backup.draft.conflict",
  failed: "backup.draft.failed",
};

const PROBLEM_MESSAGE: Record<BackupProblem, string> = {
  "not-json": "backup.problem.not-json",
  "not-backup": "backup.problem.not-backup",
  "newer-version": "backup.problem.newer-version",
  invalid: "backup.problem.invalid",
  checksum: "backup.problem.checksum",
  "file-content": "backup.problem.file-content",
  "broken-reference": "backup.problem.broken-reference",
  "conflicting-tenancies": "backup.problem.conflicting-tenancies",
};

export interface BackupPanelProps {
  data: LandlordData;
  storage?: BackupStorage;
  onRestored: (data: LandlordData) => void;
}

/** APF-20: download, verify and restore a complete backup of the landlord area. */
export function BackupPanel({ data, storage = backupStorage, onRestored }: BackupPanelProps) {
  const { t, lang } = useI18n();
  const uid = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [meta, setMeta] = useState<BackupMeta>({ lastChangeAt: null, lastBackupAt: null });
  const [storageStatus, setStorageStatus] = useState<StorageStatus>({
    usageBytes: null,
    quotaBytes: null,
    persisted: null,
  });
  const [persistDenied, setPersistDenied] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [safetySaved, setSafetySaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    storage.readBackupMeta().then(
      (value) => {
        if (live) setMeta(value);
      },
      () => undefined,
    );
    void readStorageStatus().then((value) => {
      if (live) setStorageStatus(value);
    });
    return () => {
      live = false;
    };
  }, [storage, data]);

  const formatDate = (iso: string | null) =>
    iso === null
      ? t("backup.never")
      : new Date(iso).toLocaleString(lang === "de" ? "de-DE" : "en-GB", {
          dateStyle: "medium",
          timeStyle: "short",
        });

  async function refresh() {
    try {
      setMeta(await storage.readBackupMeta());
    } catch {
      // The status is optional; the backup itself still works.
    }
    setStorageStatus(await readStorageStatus());
  }

  async function download(): Promise<boolean> {
    setError(null);
    try {
      const backup = await createBackup(storage);
      downloadText(serializeBackup(backup), backupFileName());
      setMeta(await storage.markBackedUp(new Date().toISOString()));
      setMessage(t("backup.downloaded"));
      return true;
    } catch {
      setError(t("backup.downloadError"));
      return false;
    }
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setChecked(null);
    setConfirming(false);
    setSafetySaved(false);
    setError(null);
    setMessage("");
    if (!file) return;
    const result = await checkBackupText(await file.text());
    if (!result.ok) {
      setError(t(PROBLEM_MESSAGE[result.problem]));
      return;
    }
    setChecked(result);
    setMessage(t("backup.valid"));
  }

  const existing = hasLandlordData(data) || meta.lastChangeAt !== null;

  async function startRestore() {
    if (!checked) return;
    setError(null);
    if (existing) {
      // Keep a copy of what is there now before anything is replaced.
      const saved = await download();
      if (!saved) return;
      setSafetySaved(true);
      setConfirming(true);
      return;
    }
    await doRestore();
  }

  async function doRestore() {
    if (!checked) return;
    setBusy(true);
    setError(null);
    try {
      const result = await restoreBackup(checked, storage);
      onRestored(result.data);
      setConfirming(false);
      setChecked(null);
      if (fileRef.current) fileRef.current.value = "";
      setMessage(t("backup.restored") + " " + t(DRAFT_MESSAGE[result.draft]));
      await refresh();
    } catch {
      setError(t("backup.restoreError"));
    } finally {
      setBusy(false);
    }
  }

  async function requestPersist() {
    const granted = await requestPersistentStorage();
    setPersistDenied(!granted);
    await refresh();
  }

  const reminder = backupReminder(meta, hasLandlordData(data));

  return (
    <section className="panel landlord-section landlord-backup" aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`}>{t("backup.title")}</h2>
      <p className="field-hint landlord-note" role="note">
        {t("backup.privacy")}
      </p>
      <p>
        {t("backup.lastBackup")}: <strong>{formatDate(meta.lastBackupAt)}</strong>
      </p>
      {reminder !== "none" ? (
        <p className="landlord-backup-reminder" role="status">
          {t(reminder === "never-backed-up" ? "backup.remindNever" : "backup.remindOverdue")}
        </p>
      ) : null}
      <div className="landlord-actions">
        <button type="button" className="btn btn-primary" onClick={() => void download()}>
          {t("backup.download")}
        </button>
      </div>

      <FormField label={t("backup.chooseFile")} htmlFor={`${uid}-file`}>
        <input
          id={`${uid}-file`}
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          onChange={(event) => void onFile(event)}
        />
        <p className="field-hint">{t("backup.verifyHint")}</p>
      </FormField>

      {checked ? (
        <div className="landlord-card landlord-backup-check">
          <h3>{t("backup.contents")}</h3>
          <ul>
            <li>{t("backup.countProperties", { count: checked.counts.properties })}</li>
            <li>{t("backup.countUnits", { count: checked.counts.units })}</li>
            <li>{t("backup.countDocuments", { count: checked.counts.documents })}</li>
            <li>{t("backup.countFiles", { count: checked.counts.files })}</li>
            <li>
              {checked.counts.tenantDraft ? t("backup.draftIncluded") : t("backup.draftMissing")}
            </li>
          </ul>
          {checked.migratedFrom !== null ? <p>{t("backup.migrated")}</p> : null}
          {confirming ? (
            <div className="unit-confirm" role="group" aria-label={t("backup.confirmTitle")}>
              <p>{safetySaved ? t("backup.safetySaved") : null}</p>
              <p>{t("backup.confirmReplace")}</p>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void doRestore()}
              >
                {t("backup.confirmYes")}
              </button>
              <button type="button" className="btn" onClick={() => setConfirming(false)}>
                {t("backup.cancel")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void startRestore()}
            >
              {t("backup.restore")}
            </button>
          )}
        </div>
      ) : null}

      {error ? (
        <p className="landlord-error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="landlord-status" role="status" aria-live="polite">
        {message}
      </p>

      <div className="landlord-card">
        <h3>{t("backup.storageTitle")}</h3>
        <p>
          {storageStatus.usageBytes === null
            ? t("backup.storageUnknown")
            : t("backup.storageUsage", {
                n: formatFileSize(storageStatus.usageBytes),
                total:
                  storageStatus.quotaBytes === null
                    ? "?"
                    : formatFileSize(storageStatus.quotaBytes),
              })}
        </p>
        <p>
          {storageStatus.persisted === null
            ? t("backup.persistUnknown")
            : storageStatus.persisted
              ? t("backup.persistGranted")
              : t("backup.persistNotGranted")}
        </p>
        {storageStatus.persisted === false ? (
          <button type="button" className="btn" onClick={() => void requestPersist()}>
            {t("backup.persistRequest")}
          </button>
        ) : null}
        {persistDenied ? <p role="status">{t("backup.persistDenied")}</p> : null}
        <p className="field-hint">{t("backup.persistNote")}</p>
      </div>
    </section>
  );
}
