import { z } from "zod";

export const LANGS = ["en", "de"] as const;
export const LangSchema = z.enum(LANGS);
export type Lang = z.infer<typeof LangSchema>;

/** German is the default. English only when the visitor picks it (the browser language is not consulted). */
export const DEFAULT_LANG: Lang = "de";

/** The language choice lives under its own key, so the existing prefs blob is never touched. */
export const LANG_KEY = "tenant-application.lang";

function parseStored(raw: string): Lang | null {
  // Stored as JSON ("de"), like the older single-value keys. A bare value is accepted too.
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    value = raw;
  }
  const parsed = LangSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Saved choice, else German. Reading never writes anything. */
export function loadLang(): Lang {
  try {
    const raw = localStorage.getItem(LANG_KEY);
    if (raw !== null) {
      const stored = parseStored(raw);
      if (stored) return stored;
    }
  } catch {
    // unreadable storage
  }
  return DEFAULT_LANG;
}

/**
 * Save the choice. If something unreadable is already stored under the key it is copied to a
 * timestamped backup first, so nothing saved is ever wiped.
 */
export function saveLang(lang: Lang, now: Date = new Date()): boolean {
  try {
    const existing = localStorage.getItem(LANG_KEY);
    if (existing !== null && parseStored(existing) === null) {
      localStorage.setItem(`${LANG_KEY}.backup.${now.toISOString()}`, existing);
    }
    localStorage.setItem(LANG_KEY, JSON.stringify(lang));
    return true;
  } catch {
    // Storage can be blocked (private mode); the choice then only lasts for this visit.
    return false;
  }
}

/** Keep the document language and description in step with the choice. */
export function applyLang(lang: Lang, root: HTMLElement = document.documentElement): void {
  root.lang = lang;
}

/**
 * Inline bootstrap for index.html so the first frame already has the right <html lang>.
 * Keep in sync with loadLang.
 */
export const LANG_BOOTSTRAP = `(function(){try{var lang="${DEFAULT_LANG}";var raw=localStorage.getItem("${LANG_KEY}");if(raw!=null){var v=raw;try{v=JSON.parse(raw);}catch(e){}if(v==="de"||v==="en")lang=v;}document.documentElement.lang=lang;}catch(e){}})();`;
