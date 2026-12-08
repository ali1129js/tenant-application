import { z } from "zod";

export const SCHEMES = ["light", "dark"] as const;
export const MOTIONS = ["static", "animated"] as const;
export const THEMES = ["clay", "nordic", "gloss", "neon"] as const;

export const SchemeSchema = z.enum(SCHEMES);
export const MotionSchema = z.enum(MOTIONS);
export const ThemeSchema = z.enum(THEMES);

export type Scheme = z.infer<typeof SchemeSchema>;
export type Motion = z.infer<typeof MotionSchema>;
export type Theme = z.infer<typeof ThemeSchema>;

/** Gloss is the default (in dark). Change this one line to switch. */
export const DEFAULT_THEME: Theme = "gloss";
/** First-time visitors get dark. The operating system is not followed. */
export const DEFAULT_SCHEME: Scheme = "dark";
/** Motion is static unless the visitor turns it on. Reduced motion always wins. */
export const DEFAULT_MOTION: Motion = "static";

export const PREFS_STORAGE_VERSION = 1;
export const PREFS_KEY = "tenant-application.prefs";

export interface SavedPrefs {
  version: typeof PREFS_STORAGE_VERSION;
  theme: Theme;
  scheme: Scheme;
  motion: Motion;
}

export const PrefsV1Schema = z.object({
  version: z.literal(1),
  theme: ThemeSchema,
  scheme: SchemeSchema,
  motion: MotionSchema,
});

const defaults: SavedPrefs = {
  version: PREFS_STORAGE_VERSION,
  theme: DEFAULT_THEME,
  scheme: DEFAULT_SCHEME,
  motion: DEFAULT_MOTION,
};

/** Keep unreadable data under a timestamped backup key. Never delete the original. */
export function backupPrefs(raw: string, stamp = Date.now()): string | null {
  const key = `${PREFS_KEY}.backup.${stamp}`;
  try {
    localStorage.setItem(key, raw);
    return key;
  } catch {
    return null;
  }
}

function writePrefs(prefs: SavedPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be blocked (private mode); the choice then only lasts for this visit.
  }
}

/**
 * Keep every field that is valid and fall back for the rest, so one broken field does not
 * throw away the other choices. Returns null when the value is not an object.
 */
function salvage(raw: unknown): SavedPrefs | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const theme = ThemeSchema.safeParse(rec.theme);
  const scheme = SchemeSchema.safeParse(rec.scheme);
  const motion = MotionSchema.safeParse(rec.motion);
  return {
    version: PREFS_STORAGE_VERSION,
    theme: theme.success ? theme.data : defaults.theme,
    scheme: scheme.success ? scheme.data : defaults.scheme,
    motion: motion.success ? motion.data : defaults.motion,
  };
}

/**
 * Load saved preferences. Reading never writes on a first visit. Unreadable or partly valid
 * data is copied to a backup key before the valid parts are kept; nothing is deleted.
 */
export function loadPrefs(): SavedPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw === null) return defaults;
    try {
      const json: unknown = JSON.parse(raw);
      const parsed = PrefsV1Schema.safeParse(json);
      if (parsed.success) return parsed.data;
      backupPrefs(raw);
      const salvaged = salvage(json);
      if (salvaged) {
        writePrefs(salvaged);
        return salvaged;
      }
    } catch {
      backupPrefs(raw);
    }
  } catch {
    // unreadable storage
  }
  return defaults;
}

export function savePrefs(patch: Partial<Omit<SavedPrefs, "version">>): SavedPrefs {
  const next: SavedPrefs = { ...loadPrefs(), ...patch, version: PREFS_STORAGE_VERSION };
  writePrefs(next);
  return next;
}

export const loadTheme = (): Theme => loadPrefs().theme;
export const loadScheme = (): Scheme => loadPrefs().scheme;
export const loadMotion = (): Motion => loadPrefs().motion;

export const saveTheme = (theme: Theme): void => {
  savePrefs({ theme });
};
export const saveScheme = (scheme: Scheme): void => {
  savePrefs({ scheme });
};
export const saveMotion = (motion: Motion): void => {
  savePrefs({ motion });
};
