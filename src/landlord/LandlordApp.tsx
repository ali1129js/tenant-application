import { useCallback, useEffect, useRef, useState } from "react";
import demo from "../data/demo-property.json";
import { useI18n } from "../i18n/useI18n";
import { landlordRepository, type LandlordRepository } from "./db";
import { PropertyForm, PropertyView, UnitForm } from "./PropertyView";
import { BackupPanel } from "./BackupPanel";
import { AgendaPanel } from "./AgendaPanel";
import { LandlordProfilePanel } from "./ContractPanel";
import { UnitView, UnknownUnit } from "./UnitView";
import { ApplicationFlow } from "../components/ApplicationFlow";
import { EMPTY_DRAFT, type ApplicationDraft } from "../form/application";
import { landlordHref, unitHref } from "./unitFile";
import type { UnitFileFields } from "./schema";
import {
  LANDLORD_SCHEMA_VERSION,
  LandlordDataSchema,
  newId,
  type LandlordData,
  type Property,
  type Unit,
  type UnitInput,
} from "./schema";
import type { Lang } from "../i18n/lang";

type Editor =
  | { kind: "property"; property?: Property }
  | { kind: "unit"; propertyId: string; unit?: Unit; parentId?: string | null };

type LoadState =
  { status: "loading" } | { status: "error" } | { status: "ready"; data: LandlordData };

function exampleData(lang: Lang): LandlordData {
  const ids = new Map(demo.units[lang].map((unit) => [unit.id, newId()]));
  return LandlordDataSchema.parse({
    version: LANDLORD_SCHEMA_VERSION,
    properties: [
      {
        id: newId(),
        name: demo.name,
        street: demo.street,
        houseNumber: demo.houseNumber,
        postalCode: demo.postalCode,
        city: demo.city,
        units: demo.units[lang].map((unit) => ({
          ...unit,
          id: ids.get(unit.id),
          parentId: unit.parentId ? ids.get(unit.parentId) : null,
        })),
      },
    ],
  });
}

/** APF-17: the landlord's properties and units, stored only in this browser. */
export function LandlordApp({
  repository = landlordRepository,
}: {
  repository?: LandlordRepository;
}) {
  const { t, lang } = useI18n();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [editor, setEditor] = useState<Editor | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("");
  const [exampleFailed, setExampleFailed] = useState(false);
  const [exampleSaving, setExampleSaving] = useState(false);
  const exampleLock = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const closeRequested = useRef(false);
  const [unitId, setUnitId] = useState(() =>
    new URLSearchParams(window.location.search).get("unit"),
  );
  const [applyMode, setApplyMode] = useState(
    () => new URLSearchParams(window.location.search).get("apply") === "1",
  );

  useEffect(() => {
    const onPopState = () => {
      setUnitId(new URLSearchParams(window.location.search).get("unit"));
      setApplyMode(new URLSearchParams(window.location.search).get("apply") === "1");
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function openUnit(id: string) {
    window.history.pushState(null, "", unitHref(id));
    setStatus("");
    setUnitId(id);
  }

  function backToList() {
    window.history.pushState(null, "", landlordHref());
    setUnitId(null);
  }

  async function unitAction(
    action: () => Promise<LandlordData>,
    message: string,
  ): Promise<boolean> {
    try {
      const data = await action();
      setState({ status: "ready", data });
      setStatus(message);
      return true;
    } catch {
      return false;
    }
  }

  useEffect(() => {
    let live = true;
    repository.load().then(
      (data) => {
        if (live) setState({ status: "ready", data });
      },
      () => {
        if (live) setState({ status: "error" });
      },
    );
    return () => {
      live = false;
    };
  }, [repository, attempt]);

  useEffect(() => {
    if (!closeRequested.current || editor) return;
    closeRequested.current = false;
    const target = returnFocus.current;
    returnFocus.current = null;
    if (target?.isConnected && !(target instanceof HTMLButtonElement && target.disabled)) {
      target.focus();
    } else {
      heading.current?.focus();
    }
  }, [editor]);

  function open(next: Editor) {
    returnFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setStatus("");
    setEditor(next);
  }

  function close() {
    closeRequested.current = true;
    setEditor(null);
  }

  async function save(action: () => Promise<LandlordData>): Promise<boolean> {
    try {
      const data = await action();
      setState({ status: "ready", data });
      setStatus(t("landlord.saved"));
      close();
      return true;
    } catch {
      return false;
    }
  }

  const reload = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  async function loadExample() {
    if (exampleLock.current) return;
    exampleLock.current = true;
    setExampleSaving(true);
    setExampleFailed(false);
    try {
      const data = await repository.loadExample(exampleData(lang));
      setState({ status: "ready", data });
      setStatus(t("landlord.saved"));
    } catch {
      setExampleFailed(true);
    } finally {
      exampleLock.current = false;
      setExampleSaving(false);
    }
  }

  function propertyForm(property?: Property) {
    return (
      <PropertyForm
        {...(property ? { property } : {})}
        onSave={(fields) => save(() => repository.saveProperty(fields))}
        onCancel={close}
      />
    );
  }

  function renderEditor(property: Property, current: Editor) {
    if (current.kind === "property") return propertyForm(current.property);
    return (
      <UnitForm
        property={property}
        {...(current.unit ? { unit: current.unit } : {})}
        parentId={current.parentId ?? null}
        onSave={(unit: UnitInput) => save(() => repository.saveUnit(property.id, unit))}
        onCancel={close}
      />
    );
  }

  if (unitId !== null && state.status === "ready") {
    let found: { property: Property; unit: Unit } | null = null;
    for (const property of state.data.properties) {
      const unit = property.units.find((other) => other.id === unitId);
      if (unit) found = { property, unit };
    }
    if (!found) return <UnknownUnit onBack={backToList} />;
    const { property, unit } = found;
    if (applyMode) {
      const saved = state.data.unitDrafts.find((d) => d.unitId === unit.id);
      const initialDraft: ApplicationDraft = saved
        ? { ...EMPTY_DRAFT, ...saved.data }
        : EMPTY_DRAFT;
      return (
        <ApplicationFlow
          key={"apply-" + unit.id}
          initialDraft={initialDraft}
          unitScope={{
            unitName: unit.name,
            saveDraft: async (draft) => {
              try {
                const next = await repository.saveUnitDraft({
                  unitId: unit.id,
                  data: draft,
                  savedAt: new Date().toISOString(),
                });
                setState({ status: "ready", data: next });
                return true;
              } catch {
                return false;
              }
            },
            clearDraft: async () => {
              try {
                const next = await repository.clearUnitDraft(unit.id);
                setState({ status: "ready", data: next });
                return true;
              } catch {
                return false;
              }
            },
            submit: async (draft) => {
              try {
                const next = await repository.submitUnitApplication({
                  id: newId(),
                  unitId: unit.id,
                  submittedAt: new Date().toISOString(),
                  chosen: false,
                  answers: draft,
                });
                setState({ status: "ready", data: next });
                return true;
              } catch {
                return false;
              }
            },
          }}
        />
      );
    }
    return (
      <>
        <UnitView
          key={unit.id}
          property={property}
          unit={unit}
          onSave={(fields: UnitFileFields) =>
            unitAction(() => repository.saveUnitFile(unit.id, fields), t("landlord.saved"))
          }
          onDuplicate={async () => {
            const before = new Set(property.units.map((other) => other.id));
            let created: string | undefined;
            const ok = await unitAction(async () => {
              const data = await repository.duplicateUnit(unit.id, t("unit.copySuffix"));
              created = data.properties
                .flatMap((other) => other.units)
                .find((other) => !before.has(other.id) && other.parentId === unit.parentId)?.id;
              return data;
            }, t("unit.duplicated"));
            if (ok && created) openUnit(created);
            return ok;
          }}
          onSetArchived={(archived) =>
            unitAction(
              () => repository.setUnitArchived(unit.id, archived),
              archived ? t("unit.archivedStatus") : t("unit.restoredStatus"),
            )
          }
          onOpenUnit={openUnit}
          onBack={backToList}
          documents={state.data.documents}
          landlordData={state.data}
          repository={repository}
          onDataChange={(data) => setState({ status: "ready", data })}
        />
        <p className="landlord-status" role="status" aria-live="polite">
          {status}
        </p>
      </>
    );
  }

  return (
    <div className="stack landlord">
      <section className="intro" aria-labelledby="landlord-title">
        <h1 id="landlord-title" ref={heading} tabIndex={-1}>
          {t("landlord.title")}
        </h1>
        <p>{t("landlord.local")}</p>
      </section>

      {state.status === "loading" ? <p>{t("landlord.loading")}</p> : null}
      {state.status === "error" ? (
        <div className="panel landlord-error" role="alert">
          <p>{t("landlord.loadError")}</p>
          <button type="button" className="btn" onClick={reload}>
            {t("landlord.retry")}
          </button>
        </div>
      ) : null}

      {state.status === "ready" ? (
        <>
          <AgendaPanel data={state.data} onOpenUnit={openUnit} />

          {state.data.properties.map((property) => {
            const active =
              editor !== null &&
              (editor.kind === "property"
                ? editor.property?.id === property.id
                : editor.propertyId === property.id);
            const id = property.id;
            return (
              <PropertyView
                key={id}
                property={property}
                disabled={editor !== null || exampleSaving}
                onEdit={() => open({ kind: "property", property })}
                onAddUnit={(parentId) => open({ kind: "unit", propertyId: property.id, parentId })}
                onEditUnit={(unit) => open({ kind: "unit", propertyId: property.id, unit })}
                onOpenUnit={openUnit}
                documents={state.data.documents}
                landlordData={state.data}
                repository={repository}
                onDataChange={(data) => setState({ status: "ready", data })}
              >
                {active && editor ? renderEditor(property, editor) : null}
              </PropertyView>
            );
          })}

          {editor?.kind === "property" && !editor.property ? propertyForm() : null}

          {state.data.properties.length === 0 && !editor ? (
            <section className="panel">
              <p>{t("landlord.empty")}</p>
              <div className="landlord-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={exampleSaving}
                  onClick={() => open({ kind: "property" })}
                >
                  {t("landlord.addProperty")}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={exampleSaving}
                  onClick={() => void loadExample()}
                >
                  {t("landlord.loadExample")}
                </button>
              </div>
              <p className="field-hint">{t("landlord.exampleNote")}</p>
              {exampleFailed ? (
                <p className="landlord-error" role="alert">
                  {t("landlord.exampleError")}
                </p>
              ) : null}
            </section>
          ) : null}

          {state.data.properties.length > 0 && !editor ? (
            <div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => open({ kind: "property" })}
              >
                {t("landlord.addProperty")}
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      {state.status === "ready" && !editor ? (
        <LandlordProfilePanel
          profile={state.data.landlordProfile}
          repository={repository}
          onDataChange={(data) => setState({ status: "ready", data })}
        />
      ) : null}

      {state.status === "ready" && !editor ? (
        <BackupPanel data={state.data} onRestored={(data) => setState({ status: "ready", data })} />
      ) : null}

      <p className="landlord-status" role="status" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
