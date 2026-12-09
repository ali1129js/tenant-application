import { EMPTY_DRAFT, type ApplicationDraft } from "../form/application";

/** Made-up values that pass every schema. */
export const VALID_DETAILS = {
  firstName: "Erika",
  lastName: "Mustermann",
  email: "erika@example.com",
  phone: "+49 30 1234567",
} as const;

export const DETAILS_ONLY: ApplicationDraft = { ...EMPTY_DRAFT, ...VALID_DETAILS };
export const COMPLETE: ApplicationDraft = { ...DETAILS_ONLY, incomeBracket: "2500-to-3500" };
