import { z } from "zod";
import { toValidationResult, type ValidationResult } from "./errors";
import { incomeBracketSchema } from "./fields";

export const INCOME_FIELDS = ["incomeBracket"] as const;
export type IncomeField = (typeof INCOME_FIELDS)[number];

/** Step 2: income bracket, one of the five ids in `src/data/income-brackets.json`. */
export const incomeStepSchema = z.object({
  incomeBracket: incomeBracketSchema,
});

/** The validated step 2 value, trimmed. */
export type Income = z.infer<typeof incomeStepSchema>;

/** What the visitor has chosen so far in step 2. Empty string means no choice yet. */
export type IncomeDraft = Record<IncomeField, string>;

export function validateIncomeStep(draft: IncomeDraft): ValidationResult<IncomeField, Income> {
  return toValidationResult(incomeStepSchema.safeParse(draft), INCOME_FIELDS);
}
