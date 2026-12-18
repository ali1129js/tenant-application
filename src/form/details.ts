import { z } from "zod";
import { toValidationResult, type ValidationResult } from "./errors";
import { ADDRESS_FIELDS, addressSchema, type AddressDraft } from "./address";
import { emailSchema, firstNameSchema, lastNameSchema, phoneSchema } from "./fields";

/** The personal details, in the order they appear. */
export const PERSONAL_FIELDS = ["firstName", "lastName", "email", "phone"] as const;
export type PersonalField = (typeof PERSONAL_FIELDS)[number];

/** Every field of step 1: the personal details, then the home address (APF-14). */
export const DETAILS_FIELDS = [...PERSONAL_FIELDS, ...ADDRESS_FIELDS] as const;
export type DetailsField = (typeof DETAILS_FIELDS)[number];

/** Step 1: personal details and home address. */
export const detailsStepSchema = z
  .object({
    firstName: firstNameSchema,
    lastName: lastNameSchema,
    email: emailSchema,
    phone: phoneSchema,
  })
  .extend(addressSchema.shape);

/** The validated step 1 values, trimmed. */
export type Details = z.infer<typeof detailsStepSchema>;

/** What the visitor has typed so far in step 1. May be empty or invalid. */
export type DetailsDraft = Record<PersonalField, string> & AddressDraft;

export function validateDetailsStep(draft: DetailsDraft): ValidationResult<DetailsField, Details> {
  return toValidationResult(detailsStepSchema.safeParse(draft), DETAILS_FIELDS);
}
