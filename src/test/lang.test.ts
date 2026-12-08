import { DEFAULT_LANG, LANG_KEY, applyLang, loadLang, saveLang } from "../i18n/lang";

describe("language choice", () => {
  it("is German by default, whatever the browser language says", () => {
    expect(DEFAULT_LANG).toBe("de");
    const nav = vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB", "en"]);
    expect(loadLang()).toBe("de");
    nav.mockRestore();
    expect(localStorage.length).toBe(0);
  });

  it("stores the choice under its own key and reads it back", () => {
    expect(LANG_KEY).toBe("tenant-application.lang");
    expect(saveLang("en")).toBe(true);
    expect(localStorage.getItem(LANG_KEY)).toBe('"en"');
    expect(loadLang()).toBe("en");
  });

  it("ignores an invalid value but keeps a backup before overwriting it", () => {
    localStorage.setItem(LANG_KEY, '"fr"');
    expect(loadLang()).toBe("de");
    saveLang("en", new Date("2026-12-08T10:00:00Z"));
    expect(localStorage.getItem(`${LANG_KEY}.backup.2026-12-08T10:00:00.000Z`)).toBe('"fr"');
    expect(loadLang()).toBe("en");
  });

  it("sets the document language", () => {
    applyLang("en");
    expect(document.documentElement.lang).toBe("en");
  });
});
