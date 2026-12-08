import {
  DEFAULT_MOTION,
  DEFAULT_SCHEME,
  DEFAULT_THEME,
  MOTIONS,
  PREFS_KEY,
  SCHEMES,
  THEMES,
  backupPrefs,
  loadMotion,
  loadPrefs,
  loadScheme,
  loadTheme,
  savePrefs,
  saveTheme,
} from "../lib/prefs";

describe("theme preferences", () => {
  it("defaults to Gloss, dark and static, and reading writes nothing", () => {
    expect(loadTheme()).toBe("gloss");
    expect(loadScheme()).toBe("dark");
    expect(loadMotion()).toBe("static");
    expect([DEFAULT_THEME, DEFAULT_SCHEME, DEFAULT_MOTION]).toEqual(["gloss", "dark", "static"]);
    expect(localStorage.length).toBe(0);
  });

  it("offers Clay, Nordic, Gloss and Neon, in light or dark only", () => {
    expect([...THEMES]).toEqual(["clay", "nordic", "gloss", "neon"]);
    expect([...SCHEMES]).toEqual(["light", "dark"]);
    expect([...MOTIONS]).toEqual(["static", "animated"]);
  });

  it("saves and reads back a choice without touching the others", () => {
    saveTheme("clay");
    expect(loadPrefs()).toEqual({ version: 1, theme: "clay", scheme: "dark", motion: "static" });
    savePrefs({ scheme: "light", motion: "animated" });
    expect(loadPrefs()).toEqual({ version: 1, theme: "clay", scheme: "light", motion: "animated" });
  });

  it("backs up unreadable data and falls back, never deleting the original", () => {
    localStorage.setItem(PREFS_KEY, "{not json");
    expect(loadPrefs().theme).toBe("gloss");
    expect(localStorage.getItem(PREFS_KEY)).toBe("{not json");
    const backups = Object.keys(localStorage).filter((k) => k.startsWith(`${PREFS_KEY}.backup.`));
    expect(backups).toHaveLength(1);
  });

  it("keeps valid fields when another one is broken, and backs the old value up", () => {
    const raw = JSON.stringify({
      version: 1,
      theme: "nordic",
      scheme: "high-contrast",
      motion: "animated",
    });
    localStorage.setItem(PREFS_KEY, raw);
    expect(loadPrefs()).toEqual({
      version: 1,
      theme: "nordic",
      scheme: "dark",
      motion: "animated",
    });
    const backups = Object.keys(localStorage).filter((k) => k.startsWith(`${PREFS_KEY}.backup.`));
    expect(backups.map((k) => localStorage.getItem(k))).toEqual([raw]);
  });

  it("returns a backup key, or null when storage is blocked", () => {
    expect(backupPrefs("x", 1)).toBe(`${PREFS_KEY}.backup.1`);
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(backupPrefs("x", 2)).toBeNull();
    expect(() => savePrefs({ theme: "neon" })).not.toThrow();
    spy.mockRestore();
  });
});
