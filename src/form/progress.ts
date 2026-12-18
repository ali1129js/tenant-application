import type { ApplicationDraft, ApplicationField } from "./application";
import {
  citySchema,
  emailSchema,
  firstNameSchema,
  houseNumberSchema,
  incomeBracketSchema,
  lastNameSchema,
  phoneSchema,
  postalCodeSchema,
  streetSchema,
} from "./fields";

/** The fields the progress counts: the original five plus the four address fields (APF-14). */
export const PROGRESS_FIELDS = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "street",
  "houseNumber",
  "postalCode",
  "city",
  "incomeBracket",
] as const satisfies readonly ApplicationField[];

const FIELD_SCHEMAS = {
  firstName: firstNameSchema,
  lastName: lastNameSchema,
  email: emailSchema,
  phone: phoneSchema,
  street: streetSchema,
  houseNumber: houseNumberSchema,
  postalCode: postalCodeSchema,
  city: citySchema,
  incomeBracket: incomeBracketSchema,
} as const;

/** True when one field passes its own schema. A filled but invalid field is not valid. */
export function isFieldValid(field: ApplicationField, draft: ApplicationDraft): boolean {
  return FIELD_SCHEMAS[field].safeParse(draft[field]).success;
}

/** How many of the counted fields are valid (0 to PROGRESS_FIELDS.length). */
export function validFieldCount(draft: ApplicationDraft): number {
  return PROGRESS_FIELDS.filter((field) => isFieldValid(field, draft)).length;
}

/**
 * Pure progress: the share of **valid** fields, rounded to a whole percent. The original counted
 * filled fields, so an invalid email such as "abc" moved its ring. Here it does not.
 */
export function progressPercent(draft: ApplicationDraft): number {
  return Math.round((validFieldCount(draft) / PROGRESS_FIELDS.length) * 100);
}
