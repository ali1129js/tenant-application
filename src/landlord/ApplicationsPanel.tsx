import { useState } from "react";
import { useI18n } from "../i18n/useI18n";
import { DRAFT_KEY, loadDraft } from "../lib/draft-storage";
import type { LandlordRepository } from "./db";
import { type LandlordData, type Property, type Unit, type UnitApplication } from "./schema";

function relatedUnitIds(property: Property, unit: Unit): Set<string> {
  const ids = new Set<string>([unit.id]);
  if (unit.parentId) {
    ids.add(unit.parentId);
    for (const other of property.units) if (other.parentId === unit.parentId) ids.add(other.id);
  }
  for (const other of property.units) if (other.parentId === unit.id) ids.add(other.id);
  return ids;
}

export function applicationHref(unitId: string): string {
  return (
    window.location.pathname + "?view=landlord&unit=" + encodeURIComponent(unitId) + "&apply=1"
  );
}

/** APF-23: applications saved for one unit. */
export function ApplicationsPanel({
  property,
  unit,
  data,
  repository,
  onDataChange,
}: {
  property: Property;
  unit: Unit;
  data: LandlordData;
  repository: LandlordRepository;
  onDataChange: (data: LandlordData) => void;
}) {
  const { t } = useI18n();
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offerCopy, setOfferCopy] = useState(() => {
    const loaded = loadDraft();
    return loaded.status === "restored" && Object.values(loaded.draft).some((v) => v !== "");
  });
  const [confirmRemoveStandalone, setConfirmRemoveStandalone] = useState(false);
  const apps = data.applications.filter((a) => a.unitId === unit.id);
  const draft = data.unitDrafts.find((d) => d.unitId === unit.id);

  async function choose(app: UnitApplication) {
    setWarning(null);
    setError(null);
    const related = relatedUnitIds(property, unit);
    const conflict = data.applications.find(
      (other) => other.id !== app.id && other.chosen && related.has(other.unitId),
    );
    try {
      onDataChange(await repository.setApplicationChosen(app.id, !app.chosen));
      if (!app.chosen && conflict) {
        const conflictUnit =
          property.units.find((u) => u.id === conflict.unitId)?.name ?? conflict.unitId;
        setWarning(t("unitApp.conflict", { name: conflictUnit }));
      }
    } catch {
      setError(t("landlord.saveError"));
    }
  }

  async function remove(app: UnitApplication) {
    if (!window.confirm(t("unitApp.deleteConfirm"))) return;
    try {
      onDataChange(await repository.deleteApplication(app.id));
    } catch {
      setError(t("landlord.saveError"));
    }
  }

  async function copyStandalone() {
    const loaded = loadDraft();
    if (loaded.status !== "restored") return;
    try {
      onDataChange(
        await repository.saveUnitDraft({
          unitId: unit.id,
          data: { ...loaded.draft },
          savedAt: new Date().toISOString(),
        }),
      );
      setOfferCopy(false);
      setConfirmRemoveStandalone(true);
    } catch {
      setError(t("landlord.saveError"));
    }
  }

  function removeStandalone() {
    if (!window.confirm(t("unitApp.removeStandaloneConfirm"))) return;
    localStorage.removeItem(DRAFT_KEY);
    setConfirmRemoveStandalone(false);
  }

  return (
    <section className="panel landlord-section" aria-labelledby="unit-applications">
      <h2 id="unit-applications">{t("unitApp.title")}</h2>
      <p className="field-hint landlord-note" role="note">
        {t("unitApp.privacy")}
      </p>
      <div className="landlord-actions">
        <a className="btn btn-primary" href={applicationHref(unit.id)}>
          {draft ? t("unitApp.continue") : t("unitApp.open")}
        </a>
      </div>
      {offerCopy ? (
        <div className="landlord-card">
          <p>{t("unitApp.copyOffer")}</p>
          <button type="button" className="btn" onClick={() => void copyStandalone()}>
            {t("unitApp.copy")}
          </button>
        </div>
      ) : null}
      {confirmRemoveStandalone ? (
        <div className="landlord-card">
          <p>{t("unitApp.copied")}</p>
          <button type="button" className="btn" onClick={removeStandalone}>
            {t("unitApp.removeStandalone")}
          </button>
        </div>
      ) : null}
      {apps.length === 0 ? (
        <p className="landlord-empty">{t("unitApp.none")}</p>
      ) : (
        <ul className="landlord-list">
          {apps.map((app) => (
            <li key={app.id}>
              <strong>
                {app.answers.firstName} {app.answers.lastName}
              </strong>
              {app.chosen ? <span> · {t("unitApp.chosen")}</span> : null}
              <div className="landlord-actions">
                <button type="button" className="btn" onClick={() => void choose(app)}>
                  {app.chosen ? t("unitApp.unchoose") : t("unitApp.choose")}
                </button>
                {!app.chosen ? (
                  <button type="button" className="btn" onClick={() => void remove(app)}>
                    {t("unitApp.delete")}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {warning ? (
        <p role="status" className="unit-warning">
          {warning}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="landlord-error">
          {error}
        </p>
      ) : null}
    </section>
  );
}
