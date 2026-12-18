import { z } from "zod";

/**
 * Stable error codes. The schemas return codes, never sentences, so the German and English
 * messages can live in the i18n files and be swapped without touching validation.
 */
export const ERROR_CODES = [
  "required",
  "tooLong",
  "invalidChars",
  "invalidEmail",
  "invalidPhone",
  "unknownBracket",
  "invalidHouseNumber",
  "invalidPostalCode",
] as const;
export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/** One error code per field that failed, keyed by field name. Valid fields are absent. */
export type FieldErrors<F extends string> = Partial<Record<F, ErrorCode>>;

export type ValidationResult<F extends string, T> =
  { ok: true; value: T; errors: FieldErrors<F> } | { ok: false; errors: FieldErrors<F> };

/** The i18n key that holds the message for a field's error, e.g. "errors.email.invalidEmail". */
export function errorMessageKey(field: string, code: ErrorCode): string {
  return `errors.${field}.${code}`;
}

/** The code a Zod issue carries: we set every message to a code, and fall back to `required`. */
function codeOf(issue: z.core.$ZodIssue): ErrorCode {
  const parsed = ErrorCodeSchema.safeParse(issue.message);
  return parsed.success ? parsed.data : "required";
}

/**
 * Turn a Zod result into field-keyed codes. Only the first issue per field is kept, and
 * because the field schemas abort on "required", an empty field reports `required` rather
 * than a format error.
 */
export function toValidationResult<F extends string, T>(
  parsed: z.ZodSafeParseResult<T>,
  fields: readonly F[],
): ValidationResult<F, T> {
  if (parsed.success) return { ok: true, value: parsed.data, errors: {} };
  const errors: FieldErrors<F> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0];
    const field = fields.find((f) => f === key);
    if (field !== undefined && errors[field] === undefined) errors[field] = codeOf(issue);
  }
  return { ok: false, errors };
}
