import { z } from "zod";
import de from "./de.json";
import en from "./en.json";
import type { Lang } from "./lang";

/** One flat file of text per language: "dotted.key": "text with {placeholders}". */
export const StringsSchema = z.record(z.string(), z.string().min(1));
export type Strings = z.infer<typeof StringsSchema>;

export const STRINGS: Readonly<Record<Lang, Strings>> = {
  en: StringsSchema.parse(en),
  de: StringsSchema.parse(de),
};

/** The only placeholders a string may use. A test rejects anything else, so typos are caught. */
export const ALLOWED_VARS = ["n", "count", "state", "name", "step", "total", "percent"] as const;

export type Vars = Readonly<Record<string, string | number>>;

/** Placeholder names used in one template, e.g. "{n} of {total}" gives ["n", "total"]. */
export function placeholdersOf(template: string): string[] {
  return [...template.matchAll(/\{([A-Za-z]+)\}/g)].map((m) => m[1] ?? "");
}

export function interpolate(template: string, vars: Vars = {}): string {
  return template.replace(/\{([A-Za-z]+)\}/g, (whole, key: string) => {
    const value = vars[key];
    return value === undefined ? whole : String(value);
  });
}

export interface I18n {
  lang: Lang;
  /** Text for a key. A key missing in this language falls back to English, then to the key itself. */
  t(key: string, vars?: Vars): string;
  /** Plural-aware text: looks for `key.one`, `key.other`, chosen by the language's rules. */
  tn(key: string, n: number, vars?: Vars): string;
  /** True when the key has its own text in this language (not just the English fallback). */
  has(key: string): boolean;
  num(value: number): string;
}

export function createI18n(lang: Lang, tables: Readonly<Record<Lang, Strings>> = STRINGS): I18n {
  const own = tables[lang];
  const fallback = tables.en;
  const lookup = (key: string): string | undefined => own[key] ?? fallback[key];
  const rules = new Intl.PluralRules(lang);
  const numberFormat = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });

  const t = (key: string, vars?: Vars): string => interpolate(lookup(key) ?? key, vars);
  return {
    lang,
    t,
    tn(key, n, vars) {
      const category = rules.select(n);
      const chosen =
        [`${key}.${category}`, `${key}.other`].find(
          (candidate) => lookup(candidate) !== undefined,
        ) ?? key;
      return interpolate(lookup(chosen) ?? key, { n, ...vars });
    },
    has: (key) => own[key] !== undefined,
    num: (value) => numberFormat.format(value),
  };
}

/** English, used wherever no provider is mounted (and by plain functions that take no language). */
export const ENGLISH: I18n = createI18n("en");
