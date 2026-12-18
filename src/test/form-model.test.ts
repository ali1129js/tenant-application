import { EMPTY_DRAFT, validateApplication, type ApplicationDraft } from "../form/application";
import { DETAILS_FIELDS, validateDetailsStep } from "../form/details";
import { errorMessageKey, ERROR_CODES, type ErrorCode } from "../form/errors";
import { INCOME_FIELDS, validateIncomeStep } from "../form/income";
import { isFieldValid, progressPercent, PROGRESS_FIELDS, validFieldCount } from "../form/progress";
import { STRINGS } from "../i18n/strings";

const VALID: ApplicationDraft = {
  firstName: "Erika",
  lastName: "Mustermann",
  email: "erika.mustermann@example.com",
  phone: "+49 30 1234567",
  street: "Beispielstraße",
  houseNumber: "12a",
  postalCode: "10115",
  city: "Berlin",
  incomeBracket: "2500-to-3500",
};

type FieldCase = { value: string; code: ErrorCode | null };

/** Table-driven cases per field: valid, empty and invalid values. `code: null` means valid. */
const FIELD_CASES: Record<(typeof PROGRESS_FIELDS)[number], FieldCase[]> = {
  firstName: [
    { value: "Erika", code: null },
    { value: "  Erika  ", code: null },
    { value: "Anne-Marie", code: null },
    { value: "Jörg", code: null },
    { value: "O'Neil", code: null },
    { value: "Çağla", code: null },
    { value: "x".repeat(80), code: null },
    { value: "", code: "required" },
    { value: "   ", code: "required" },
    { value: "x".repeat(81), code: "tooLong" },
    { value: "Erika3", code: "invalidChars" },
    { value: "Erika!", code: "invalidChars" },
    { value: "-Erika", code: "invalidChars" },
    { value: "Anna--Marie", code: "invalidChars" },
  ],
  lastName: [
    { value: "Mustermann", code: null },
    { value: "Müller-Lüdenscheidt", code: null },
    { value: "von der Heide", code: null },
    { value: "", code: "required" },
    { value: "\t", code: "required" },
    { value: "y".repeat(81), code: "tooLong" },
    { value: "Müller99", code: "invalidChars" },
  ],
  email: [
    { value: "erika@example.com", code: null },
    { value: "  erika@example.com ", code: null },
    { value: "erika+demo@sub.example.co.uk", code: null },
    { value: "", code: "required" },
    { value: "   ", code: "required" },
    { value: "abc", code: "invalidEmail" },
    { value: "erika@", code: "invalidEmail" },
    { value: "@example.com", code: "invalidEmail" },
    { value: "erika@example", code: "invalidEmail" },
    { value: "erika example@example.com", code: "invalidEmail" },
    { value: `${"a".repeat(250)}@example.com`, code: "tooLong" },
  ],
  phone: [
    { value: "030 1234567", code: null },
    { value: "+49 30 1234567", code: null },
    { value: "+49 (0)30 123-4567", code: null },
    { value: "0176/12345678", code: null },
    { value: "123456", code: null },
    { value: "", code: "required" },
    { value: "  ", code: "required" },
    { value: "12345", code: "invalidPhone" },
    { value: "1234567890123456", code: "invalidPhone" },
    { value: "call me", code: "invalidPhone" },
    { value: "030 1234567 ext. 4", code: "invalidPhone" },
    { value: "++49 30 1234567", code: "invalidPhone" },
    { value: "49+30 1234567", code: "invalidPhone" },
  ],
  street: [
    { value: "Beispielstraße", code: null },
    { value: "  Am Markt  ", code: null },
    { value: "Straße des 17. Juni", code: null },
    { value: "x".repeat(120), code: null },
    { value: "", code: "required" },
    { value: "   ", code: "required" },
    { value: "x".repeat(121), code: "tooLong" },
  ],
  houseNumber: [
    { value: "12", code: null },
    { value: "12a", code: null },
    { value: " 7 ", code: null },
    { value: "3-5", code: null },
    { value: "7/1", code: null },
    { value: "", code: "required" },
    { value: "a12", code: "invalidHouseNumber" },
    { value: "12 a", code: "invalidHouseNumber" },
    { value: "12345678901", code: "tooLong" },
  ],
  postalCode: [
    { value: "10115", code: null },
    { value: " 01067 ", code: null },
    { value: "", code: "required" },
    { value: "1011", code: "invalidPostalCode" },
    { value: "101155", code: "invalidPostalCode" },
    { value: "1011a", code: "invalidPostalCode" },
  ],
  city: [
    { value: "Berlin", code: null },
    { value: "Frankfurt am Main", code: null },
    { value: "Halle an der Saale", code: null },
    { value: "Sankt Andreasberg", code: null },
    { value: "", code: "required" },
    { value: "x".repeat(81), code: "tooLong" },
    { value: "Berlin2", code: "invalidChars" },
  ],
  incomeBracket: [
    { value: "under-1500", code: null },
    { value: "1500-to-2500", code: null },
    { value: "2500-to-3500", code: null },
    { value: "3500-to-5000", code: null },
    { value: "5000-and-more", code: null },
    { value: " 5000-and-more ", code: null },
    { value: "", code: "required" },
    { value: "0-1000", code: "unknownBracket" },
    { value: "UNDER-1500", code: "unknownBracket" },
  ],
};

const rows = PROGRESS_FIELDS.flatMap((field) => FIELD_CASES[field].map((c) => ({ field, ...c })));

describe("field schemas (table-driven)", () => {
  it.each(rows)("$field = $value -> $code", ({ field, value, code }) => {
    const draft = { ...VALID, [field]: value };
    const result = validateApplication(draft);
    if (code === null) {
      expect(result.errors).toEqual({});
      expect(result.ok).toBe(true);
    } else {
      expect(result.ok).toBe(false);
      expect(result.errors).toEqual({ [field]: code });
    }
    expect(isFieldValid(field, draft)).toBe(code === null);
  });
});

describe("step schemas", () => {
  it("step 1 reports every invalid detail field at once, keyed by field", () => {
    const result = validateDetailsStep({
      firstName: "",
      lastName: "Müller2",
      email: "abc",
      phone: "12",
      street: "",
      houseNumber: "a1",
      postalCode: "123",
      city: "Berlin2",
    });
    expect(result).toEqual({
      ok: false,
      errors: {
        firstName: "required",
        lastName: "invalidChars",
        email: "invalidEmail",
        phone: "invalidPhone",
        street: "required",
        houseNumber: "invalidHouseNumber",
        postalCode: "invalidPostalCode",
        city: "invalidChars",
      },
    });
  });

  it("step 1 returns the trimmed values when valid", () => {
    const result = validateDetailsStep({
      firstName: " Erika ",
      lastName: " Mustermann ",
      email: " erika@example.com ",
      phone: " 030 1234567 ",
      street: " Beispielstraße ",
      houseNumber: " 12a ",
      postalCode: " 10115 ",
      city: " Berlin ",
    });
    expect(result).toEqual({
      ok: true,
      value: {
        firstName: "Erika",
        lastName: "Mustermann",
        email: "erika@example.com",
        phone: "030 1234567",
        street: "Beispielstraße",
        houseNumber: "12a",
        postalCode: "10115",
        city: "Berlin",
      },
      errors: {},
    });
  });

  it("step 1 ignores the income field, which belongs to step 2", () => {
    const fullDraft: ApplicationDraft = { ...VALID, incomeBracket: "" };
    const result = validateDetailsStep(fullDraft);
    expect(result.ok).toBe(true);
  });

  it("step 2 validates only the income bracket", () => {
    expect(validateIncomeStep({ ...EMPTY_DRAFT, incomeBracket: "under-1500" }).ok).toBe(true);
    expect(validateIncomeStep(EMPTY_DRAFT)).toEqual({
      ok: false,
      errors: { incomeBracket: "required" },
    });
  });

  it("the combined schema needs both steps", () => {
    expect(validateApplication(VALID).ok).toBe(true);
    expect(validateApplication({ ...VALID, incomeBracket: "" })).toEqual({
      ok: false,
      errors: { incomeBracket: "required" },
    });
    expect(validateApplication(EMPTY_DRAFT)).toEqual({
      ok: false,
      errors: {
        firstName: "required",
        lastName: "required",
        email: "required",
        phone: "required",
        street: "required",
        houseNumber: "required",
        postalCode: "required",
        city: "required",
        incomeBracket: "required",
      },
    });
  });

  it("lists nine fields across the two steps", () => {
    expect([...DETAILS_FIELDS, ...INCOME_FIELDS]).toEqual([...PROGRESS_FIELDS]);
  });
});

describe("error codes and messages", () => {
  it("returns only known codes", () => {
    const known = new Set<string>(ERROR_CODES);
    for (const row of rows) if (row.code !== null) expect(known.has(row.code)).toBe(true);
  });

  it("has a German and an English message for every error code a field can produce", () => {
    const pairs = new Set(rows.filter((r) => r.code !== null).map((r) => `${r.field}|${r.code}`));
    for (const pair of pairs) {
      const [field = "", code = ""] = pair.split("|");
      const key = errorMessageKey(field, code as ErrorCode);
      expect(STRINGS.de[key], `de ${key}`).toBeDefined();
      expect(STRINGS.en[key], `en ${key}`).toBeDefined();
    }
  });

  it("has no error message key that no field can produce", () => {
    const produced = new Set(
      rows.filter((r) => r.code !== null).map((r) => errorMessageKey(r.field, r.code as ErrorCode)),
    );
    const listed = Object.keys(STRINGS.en).filter((k) => k.startsWith("errors."));
    expect(listed.filter((k) => !produced.has(k))).toEqual([]);
  });
});

describe("progressPercent", () => {
  it("is 0 for an empty draft and 100 when all nine fields are valid", () => {
    expect(progressPercent(EMPTY_DRAFT)).toBe(0);
    expect(progressPercent(VALID)).toBe(100);
  });

  it.each([
    { filled: ["firstName"], percent: 11 },
    { filled: ["firstName", "email"], percent: 22 },
    { filled: ["firstName", "lastName", "phone"], percent: 33 },
    { filled: ["firstName", "lastName", "email", "incomeBracket"], percent: 44 },
    { filled: ["firstName", "lastName", "email", "phone", "incomeBracket"], percent: 56 },
    { filled: [...PROGRESS_FIELDS], percent: 100 },
  ] as const)("gives $percent% for $filled.length valid fields", ({ filled, percent }) => {
    const draft: ApplicationDraft = { ...EMPTY_DRAFT };
    for (const field of filled) draft[field] = VALID[field];
    expect(progressPercent(draft)).toBe(percent);
    expect(validFieldCount(draft)).toBe(filled.length);
  });

  it("does not count an invalid email, although the field is filled", () => {
    const draft = { ...VALID, email: "abc" };
    expect(validFieldCount(draft)).toBe(8);
    expect(progressPercent(draft)).toBe(89);
  });

  it.each([
    ["firstName", "   "],
    ["lastName", "Müller2"],
    ["phone", "12345"],
    ["incomeBracket", "0-1000"],
  ] as const)("does not count a filled but invalid %s", (field, value) => {
    expect(progressPercent({ ...VALID, [field]: value })).toBe(89);
  });

  it("counts whitespace-padded valid values", () => {
    expect(progressPercent({ ...VALID, email: "  erika@example.com  " })).toBe(100);
  });

  it("does not change the draft it is given", () => {
    const draft = { ...VALID, email: "  abc " };
    const copy = { ...draft };
    progressPercent(draft);
    expect(draft).toEqual(copy);
  });
});
