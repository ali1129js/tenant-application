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

export const STREET_MAX = 120;
export const HOUSE_NUMBER_MAX = 10;
export const CITY_MAX = 80;

/** A house number starts with a digit and may carry a letter, a range or a suffix: 12, 12a, 3-5, 7/1. */
const HOUSE_NUMBER_PATTERN = /^\d+[\p{L}]?(?:\s?[/-]\s?\d+[\p{L}]?)?$/u;
/** Letters (with marks), joined by single spaces, hyphens, apostrophes, dots or slashes. */
const CITY_PATTERN = /^[\p{L}\p{M}]+(?:[ .'’/-][\p{L}\p{M}]+)*\.?$/u;
/** A German postal code has exactly five digits. */
const POSTAL_CODE_PATTERN = /^\d{5}$/;

export const streetSchema = z
  .string()
  .trim()
  .min(1, { error: "required", abort: true })
  .max(STREET_MAX, { error: "tooLong" });

export const houseNumberSchema = z
  .string()
  .trim()
  .min(1, { error: "required", abort: true })
  .max(HOUSE_NUMBER_MAX, { error: "tooLong", abort: true })
  .regex(HOUSE_NUMBER_PATTERN, { error: "invalidHouseNumber" });

export const postalCodeSchema = z
  .string()
  .trim()
  .min(1, { error: "required", abort: true })
  .regex(POSTAL_CODE_PATTERN, { error: "invalidPostalCode" });

export const citySchema = z
  .string()
  .trim()
  .min(1, { error: "required", abort: true })
  .max(CITY_MAX, { error: "tooLong", abort: true })
  .regex(CITY_PATTERN, { error: "invalidChars" });
