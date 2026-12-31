import type { Lang } from "../i18n/lang";

/** Display a calendar date without converting it through a time zone. Stored values stay ISO. */
export function formatDay(value: string, lang: Lang): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const [, year, month, day] = match;
  return lang === "de" ? `${day}.${month}.${year}` : `${day}/${month}/${year}`;
}
