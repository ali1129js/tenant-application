import { INCOME_BRACKETS, INCOME_BRACKET_IDS, IncomeBracketsSchema } from "../data/income-brackets";
import { STRINGS } from "../i18n/strings";

const valid = INCOME_BRACKETS.map((b) => ({ ...b, labelKey: { ...b.labelKey } }));

describe("income brackets data file", () => {
  it("holds the five modernised brackets Ali accepted, in order", () => {
    expect(INCOME_BRACKETS.map((b) => [b.id, b.min, b.max])).toEqual([
      ["under-1500", 0, 1500],
      ["1500-to-2500", 1500, 2500],
      ["2500-to-3500", 2500, 3500],
      ["3500-to-5000", 3500, 5000],
      ["5000-and-more", 5000, null],
    ]);
    expect(INCOME_BRACKET_IDS).toHaveLength(5);
  });

  it("points every bracket at a label that exists in German and in English", () => {
    for (const bracket of INCOME_BRACKETS) {
      expect(STRINGS.de[bracket.labelKey.de], `${bracket.id} de`).toBeDefined();
      expect(STRINGS.en[bracket.labelKey.en], `${bracket.id} en`).toBeDefined();
    }
  });

  it("shows the agreed labels", () => {
    const de = INCOME_BRACKETS.map((b) => STRINGS.de[b.labelKey.de]);
    const en = INCOME_BRACKETS.map((b) => STRINGS.en[b.labelKey.en]);
    expect(de).toEqual([
      "Unter 1.500 €",
      "1.500 € bis unter 2.500 €",
      "2.500 € bis unter 3.500 €",
      "3.500 € bis unter 5.000 €",
      "5.000 € und mehr",
    ]);
    expect(en).toEqual([
      "Under €1,500",
      "€1,500 to under €2,500",
      "€2,500 to under €3,500",
      "€3,500 to under €5,000",
      "€5,000 and more",
    ]);
  });

  it.each([
    ["four brackets", valid.slice(0, 4)],
    ["a gap between brackets", valid.map((b, i) => (i === 2 ? { ...b, min: 2600 } : b))],
    ["an overlap between brackets", valid.map((b, i) => (i === 2 ? { ...b, min: 2400 } : b))],
    ["a duplicate id", valid.map((b, i) => (i === 1 ? { ...b, id: "under-1500" } : b))],
    ["an open end before the last", valid.map((b, i) => (i === 3 ? { ...b, max: null } : b))],
    ["a closed last bracket", valid.map((b, i) => (i === 4 ? { ...b, max: 9000 } : b))],
    ["a negative minimum", valid.map((b, i) => (i === 0 ? { ...b, min: -1 } : b))],
    [
      "an id that is not kebab-case",
      valid.map((b, i) => (i === 0 ? { ...b, id: "Under 1500" } : b)),
    ],
  ])("rejects %s", (_name, data) => {
    expect(IncomeBracketsSchema.safeParse(data).success).toBe(false);
  });
});
