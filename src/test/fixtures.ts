import { EMPTY_DRAFT, type ApplicationDraft } from "../form/application";

/** Made-up values that pass every schema. */
export const VALID_DETAILS = {
  firstName: "Erika",
  lastName: "Mustermann",
  email: "erika@example.com",
  phone: "+49 30 1234567",
} as const;

/** Made-up address values that pass every schema. */
export const VALID_ADDRESS = {
  street: "Beispielstraße",
  houseNumber: "12a",
  postalCode: "10115",
  city: "Berlin",
} as const;

export const DETAILS_ONLY: ApplicationDraft = {
  ...EMPTY_DRAFT,
  ...VALID_DETAILS,
  ...VALID_ADDRESS,
};
export const COMPLETE: ApplicationDraft = { ...DETAILS_ONLY, incomeBracket: "2500-to-3500" };
