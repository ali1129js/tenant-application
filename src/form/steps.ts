import type { ApplicationDraft } from "./application";
import { validateDetailsStep } from "./details";
import { validateIncomeStep } from "./income";

/** The three steps, in order. The id is what `?step=` carries. */
export const STEP_IDS = ["details", "income", "review"] as const;
export type StepId = (typeof STEP_IDS)[number];

export const FIRST_STEP: StepId = STEP_IDS[0];

/** The step id a `?step=` value names, or undefined for anything else (missing, typo, "2"). */
export function parseStep(value: string | null | undefined): StepId | undefined {
  return STEP_IDS.find((id) => id === value);
}

export function stepNumber(step: StepId): number {
  return STEP_IDS.indexOf(step) + 1;
}

/**
 * True when the step's own fields are all valid. The review step has no fields and is only
 * finished by submitting (a later card), so it is never complete here.
 */
export function isStepComplete(step: StepId, draft: ApplicationDraft): boolean {
  if (step === "details") return validateDetailsStep(draft).ok;
  if (step === "income") return validateIncomeStep(draft).ok;
  return false;
}

/** The first step whose fields are not all valid. When both are valid that is the review. */
export function firstIncompleteStep(draft: ApplicationDraft): StepId {
  return STEP_IDS.find((id) => !isStepComplete(id, draft)) ?? "review";
}

/** A visitor may open any step up to and including the first incomplete one. */
export function isStepReachable(step: StepId, draft: ApplicationDraft): boolean {
  return STEP_IDS.indexOf(step) <= STEP_IDS.indexOf(firstIncompleteStep(draft));
}

export type StepStatus = "current" | "done" | "open" | "locked";

/** What the stepper shows: the current step, finished steps, the next open one, and locked ones. */
export function stepStatus(step: StepId, current: StepId, draft: ApplicationDraft): StepStatus {
  if (step === current) return "current";
  if (!isStepReachable(step, draft)) return "locked";
  return isStepComplete(step, draft) ? "done" : "open";
}

/**
 * The skip guard. Given the step the URL asks for, return the step to show:
 * a missing or unknown value gives the first step, a step beyond the first incomplete one
 * gives that incomplete step, and anything earlier is allowed (going back is always fine).
 */
export function resolveStep(requested: string | null | undefined, draft: ApplicationDraft): StepId {
  const wanted = parseStep(requested);
  if (wanted === undefined) return FIRST_STEP;
  return isStepReachable(wanted, draft) ? wanted : firstIncompleteStep(draft);
}

export type EditableStepId = Exclude<StepId, "review">;

/** Which step the visitor sees, and whether it is open for editing from the review. */
export interface StepView {
  step: StepId;
  edit: boolean;
}

/** True for the two steps that have fields, so the review can send the visitor back to them. */
export function isEditableStep(step: StepId): step is EditableStepId {
  return step !== "review";
}

/**
 * The step guard plus the edit flag. `?edit=1` only counts on a step with fields and only
 * once the review is reachable (both steps valid), because editing starts from the review.
 * Anything else drops the flag, so a typed address cannot open a half-finished edit.
 */
export function resolveView(
  requestedStep: string | null | undefined,
  requestedEdit: string | null | undefined,
  draft: ApplicationDraft,
): StepView {
  const step = resolveStep(requestedStep, draft);
  const reviewReachable = firstIncompleteStep(draft) === "review";
  return { step, edit: requestedEdit === "1" && isEditableStep(step) && reviewReachable };
}
