import { useCallback, useEffect, useRef, useState } from "react";
import type { ApplicationDraft } from "./application";
import { resolveView, type StepId, type StepView } from "./steps";

const STEP_PARAM = "step";
const EDIT_PARAM = "edit";

function requestedView(draft: ApplicationDraft): StepView {
  const params = new URLSearchParams(window.location.search);
  return resolveView(params.get(STEP_PARAM), params.get(EDIT_PARAM), draft);
}

function urlFor({ step, edit }: StepView): string {
  const url = new URL(window.location.href);
  url.searchParams.set(STEP_PARAM, step);
  if (edit) url.searchParams.set(EDIT_PARAM, "1");
  else url.searchParams.delete(EDIT_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

function currentUrl(): string {
  const { pathname, search, hash } = window.location;
  return `${pathname}${search}${hash}`;
}

/** Make the address bar say `view` without adding a history entry. */
function syncUrl(view: StepView): void {
  const target = urlFor(view);
  if (currentUrl() !== target) window.history.replaceState(view, "", target);
}

export interface GoToOptions {
  /** Open the step for editing from the review (`?edit=1`). */
  edit?: boolean;
  /** Replace the current history entry instead of adding one. Used when an edit ends. */
  replace?: boolean;
}

export interface StepNavigation {
  step: StepId;
  /** True while a step is open for editing from the review. */
  edit: boolean;
  /** Open a step. Each move adds a history entry (unless `replace`), and the skip guard applies. */
  goTo: (next: StepId, options?: GoToOptions) => void;
}

/**
 * Keeps the current step in `?step=` and the edit flag in `?edit=1`. Back and forward restore
 * them (popstate), and every address, typed or from history, goes through `resolveView`, so a
 * visitor cannot land on a step beyond the first incomplete one or start an edit too early.
 */
export function useStepNavigation(draft: ApplicationDraft): StepNavigation {
  const [view, setView] = useState<StepView>(() => requestedView(draft));
  const draftRef = useRef(draft);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  // A typed address that asked for a locked or unknown step is rewritten to the view shown.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("view") === "landlord") return;
    syncUrl(view);
  }, [view]);

  useEffect(() => {
    const onPopState = () => {
      // The landlord area has its own URL; leave it alone while the tenant form is hidden.
      if (new URLSearchParams(window.location.search).get("view") === "landlord") return;
      const resolved = requestedView(draftRef.current);
      syncUrl(resolved);
      setView(resolved);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const goTo = useCallback(
    (next: StepId, options: GoToOptions = {}) => {
      const wanted = resolveView(next, options.edit ? "1" : null, draft);
      if (wanted.step === view.step && wanted.edit === view.edit) return;
      if (options.replace) window.history.replaceState(wanted, "", urlFor(wanted));
      else window.history.pushState(wanted, "", urlFor(wanted));
      setView(wanted);
    },
    [draft, view],
  );

  return { step: view.step, edit: view.edit, goTo };
}
