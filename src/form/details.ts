import { z } from "zod";
import { toValidationResult, type ValidationResult } from "./errors";
import { emailSchema, firstNameSchema, lastNameSchema, phoneSchema } from "./fields";

export const DETAILS_FIELDS = ["firstName", "lastName", "email", "phone"] as const;
export type DetailsField = (typeof DETAILS_FIELDS)[number];

/** Step 1: personal details. */
export const detailsStepSchema = z.object({
  firstName: firstNameSchema,
  lastName: lastNameSchema,
  email: emailSchema,
  phone: phoneSchema,
});

/** The validated step 1 values, trimmed. */
export type Details = z.infer<typeof detailsStepSchema>;

/** What the visitor has typed so far in step 1. May be empty or invalid. */
export type DetailsDraft = Record<DetailsField, string>;

export function validateDetailsStep(draft: DetailsDraft): ValidationResult<DetailsField, Details> {
  return toValidationResult(detailsStepSchema.safeParse(draft), DETAILS_FIELDS);
}
