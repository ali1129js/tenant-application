import { useCallback, useEffect, useRef, useState } from "react";
import demo from "../data/demo-property.json";
import { useI18n } from "../i18n/useI18n";
import { landlordRepository, type LandlordRepository } from "./db";
import { PropertyForm, PropertyView, UnitForm } from "./PropertyView";
import { LandlordDataSchema, newId, type LandlordData, type Property, type Unit } from "./schema";
import type { Lang } from "../i18n/lang";

type Editor =
  | { kind: "property"; property?: Property }
  | { kind: "unit"; propertyId: string; unit?: Unit; parentId?: string | null };

type LoadState =
  { status: "loading" } | { status: "error" } | { status: "ready"; data: LandlordData };

function exampleData(lang: Lang): LandlordData {
  const ids = new Map(demo.units[lang].map((unit) => [unit.id, newId()]));
  return LandlordDataSchema.parse({
    version: 1,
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
        onSave={(unit: Unit) => save(() => repository.saveUnit(property.id, unit))}
        onCancel={close}
      />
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

      <p className="landlord-status" role="status" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
