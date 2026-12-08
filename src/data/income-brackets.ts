import { z } from "zod";
import raw from "./income-brackets.json";

/**
 * One income bracket of net monthly household income in EUR.
 * The range is `min` inclusive and `max` exclusive; `max: null` means open-ended ("and more").
 * The labels are i18n keys, so the text lives in `de.json` and `en.json`.
 */
export const IncomeBracketSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "id must be kebab-case"),
    min: z.number().int().nonnegative(),
    max: z.number().int().positive().nullable(),
    labelKey: z.object({ de: z.string().min(1), en: z.string().min(1) }).strict(),
  })
  .strict();
export type IncomeBracket = z.infer<typeof IncomeBracketSchema>;

/** Exactly five brackets (as in the original), with unique ids and no gaps or overlaps. */
export const IncomeBracketsSchema = z
  .array(IncomeBracketSchema)
  .length(5)
  .superRefine((brackets, ctx) => {
    const seen = new Set<string>();
    brackets.forEach((bracket, i) => {
      if (seen.has(bracket.id)) {
        ctx.addIssue({ code: "custom", message: `duplicate id ${bracket.id}`, path: [i, "id"] });
      }
      seen.add(bracket.id);

      const isLast = i === brackets.length - 1;
      if (isLast && bracket.max !== null) {
        ctx.addIssue({
          code: "custom",
          message: "the last bracket is open-ended",
          path: [i, "max"],
        });
      }
      if (!isLast) {
        if (bracket.max === null) {
          ctx.addIssue({
            code: "custom",
            message: "only the last bracket may be open-ended",
            path: [i, "max"],
          });
        } else if (bracket.max <= bracket.min) {
          ctx.addIssue({ code: "custom", message: "max must be above min", path: [i, "max"] });
        }
      }
      const next = brackets[i + 1];
      if (next && bracket.max !== next.min) {
        ctx.addIssue({
          code: "custom",
          message: "brackets must meet without gaps or overlaps",
          path: [i + 1, "min"],
        });
      }
    });
  });

/** The five brackets, checked with Zod when the module loads. Changing a bracket is a data edit. */
export const INCOME_BRACKETS: readonly IncomeBracket[] = IncomeBracketsSchema.parse(raw);

/** The ids a visitor may choose, in display order. */
export const INCOME_BRACKET_IDS: readonly string[] = INCOME_BRACKETS.map((b) => b.id);

export function isIncomeBracketId(value: string): boolean {
  return INCOME_BRACKET_IDS.includes(value);
}
