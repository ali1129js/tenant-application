import { z } from "zod";
import { isIncomeBracketId } from "../data/income-brackets";

export const NAME_MAX = 80;
export const EMAIL_MAX = 254;

/** Letters (with marks such as umlauts), joined by single spaces, hyphens, apostrophes or dots. */
const NAME_PATTERN = /^[\p{L}\p{M}]+(?:[ .'’-][\p{L}\p{M}]+)*\.?$/u;

/** Characters a phone number may contain before separators are removed. */
const PHONE_CHARS = /^[+0-9\s()./-]+$/;
const PHONE_SEPARATORS = /[\s()./-]/g;
/** After removing separators: an optional leading +, then 6 to 15 digits (E.164 allows 15). */
const PHONE_DIGITS = /^\+?[0-9]{6,15}$/;

const nameSchema = z
  .string()
  .trim()
  .min(1, { error: "required", abort: true })
  .max(NAME_MAX, { error: "tooLong", abort: true })
  .regex(NAME_PATTERN, { error: "invalidChars" });

export const firstNameSchema = nameSchema;
export const lastNameSchema = nameSchema;

export const emailSchema = z
  .string()
  .trim()
  .min(1, { error: "required", abort: true })
  .max(EMAIL_MAX, { error: "tooLong", abort: true })
  .pipe(z.email({ error: "invalidEmail" }));

export const phoneSchema = z
  .string()
  .trim()
  .min(1, { error: "required", abort: true })
  .refine((value) => PHONE_CHARS.test(value), { error: "invalidPhone", abort: true })
  .refine((value) => PHONE_DIGITS.test(value.replace(PHONE_SEPARATORS, "")), {
    error: "invalidPhone",
  });

/** One of the five ids from `src/data/income-brackets.json`. */
export const incomeBracketSchema = z
  .string()
  .trim()
  .min(1, { error: "required", abort: true })
  .refine(isIncomeBracketId, { error: "unknownBracket" });
