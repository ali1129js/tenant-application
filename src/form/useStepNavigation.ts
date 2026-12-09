import { useCallback, useEffect, useRef, useState } from "react";
import type { ApplicationDraft } from "./application";
import { resolveStep, type StepId } from "./steps";

const PARAM = "step";

function requestedStep(): string | null {
  return new URLSearchParams(window.location.search).get(PARAM);
}

function urlFor(step: StepId): string {
  const url = new URL(window.location.href);
  url.searchParams.set(PARAM, step);
  return `${url.pathname}${url.search}${url.hash}`;
}

function currentUrl(): string {
  const { pathname, search, hash } = window.location;
  return `${pathname}${search}${hash}`;
}

/** Make the address bar say `step` without adding a history entry. */
function syncUrl(step: StepId): void {
  const target = urlFor(step);
  if (currentUrl() !== target) window.history.replaceState({ step }, "", target);
}

export interface StepNavigation {
  step: StepId;
  /** Open a step. Each move adds a history entry, and the skip guard applies here too. */
  goTo: (next: StepId) => void;
}

/**
 * Keeps the current step in `?step=`. Back and forward restore it (popstate), and every
 * address, typed or from history, goes through `resolveStep`, so a visitor cannot land on a
 * step beyond the first incomplete one.
 */
export function useStepNavigation(draft: ApplicationDraft): StepNavigation {
  const [step, setStep] = useState<StepId>(() => resolveStep(requestedStep(), draft));
  const draftRef = useRef(draft);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  // A typed address that asked for a locked or unknown step is rewritten to the step shown.
  useEffect(() => {
    syncUrl(step);
  }, [step]);

  useEffect(() => {
    const onPopState = () => {
      const resolved = resolveStep(requestedStep(), draftRef.current);
      syncUrl(resolved);
      setStep(resolved);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const goTo = useCallback(
    (next: StepId) => {
      const resolved = resolveStep(next, draft);
      if (resolved === step) return;
      window.history.pushState({ step: resolved }, "", urlFor(resolved));
      setStep(resolved);
    },
    [draft, step],
  );

  return { step, goTo };
}
