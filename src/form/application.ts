import { EMPTY_ADDRESS } from "./address";
import { DETAILS_FIELDS, detailsStepSchema, type DetailsDraft } from "./details";
import { toValidationResult, type ValidationResult } from "./errors";
import { INCOME_FIELDS, incomeStepSchema, type IncomeDraft } from "./income";

export const APPLICATION_FIELDS = [...DETAILS_FIELDS, ...INCOME_FIELDS] as const;
export type ApplicationField = (typeof APPLICATION_FIELDS)[number];

/** The whole application: step 1 and step 2 combined. Review (step 3) has no fields of its own. */
export const applicationSchema = detailsStepSchema.extend(incomeStepSchema.shape);

/** The validated application, trimmed. Only exists when every field is valid. */
export type Application = ReturnType<typeof applicationSchema.parse>;

/** The in-progress form as typed. This is what later cards keep in state and save as a draft. */
export type ApplicationDraft = DetailsDraft & IncomeDraft;

export const EMPTY_DRAFT: ApplicationDraft = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  incomeBracket: "",
  ...EMPTY_ADDRESS,
};

export function validateApplication(
  draft: ApplicationDraft,
): ValidationResult<ApplicationField, Application> {
  return toValidationResult(applicationSchema.safeParse(draft), APPLICATION_FIELDS);
}
