import type { ApplicationDraft, ApplicationField } from "./application";
import {
  emailSchema,
  firstNameSchema,
  incomeBracketSchema,
  lastNameSchema,
  phoneSchema,
} from "./fields";

/** The five fields the progress counts, as in the original form. */
export const PROGRESS_FIELDS = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "incomeBracket",
] as const satisfies readonly ApplicationField[];

/** Each valid field adds 20%, so progress moves in steps of 20%. */
export const PROGRESS_STEP = 20;

const PROGRESS_VALUES = [0, 20, 40, 60, 80, 100] as const;
export type ProgressPercent = (typeof PROGRESS_VALUES)[number];

const FIELD_SCHEMAS = {
  firstName: firstNameSchema,
  lastName: lastNameSchema,
  email: emailSchema,
  phone: phoneSchema,
  incomeBracket: incomeBracketSchema,
} as const;

/** True when one field passes its own schema. A filled but invalid field is not valid. */
export function isFieldValid(field: ApplicationField, draft: ApplicationDraft): boolean {
  return FIELD_SCHEMAS[field].safeParse(draft[field]).success;
}

/** How many of the five fields are valid (0 to 5). */
export function validFieldCount(draft: ApplicationDraft): number {
  return PROGRESS_FIELDS.filter((field) => isFieldValid(field, draft)).length;
}

/**
 * Pure progress: 20% for each **valid** field. The original counted filled fields, so an
 * invalid email such as "abc" moved its ring. Here it does not.
 */
export function progressPercent(draft: ApplicationDraft): ProgressPercent {
  return PROGRESS_VALUES[validFieldCount(draft)] ?? 0;
}
