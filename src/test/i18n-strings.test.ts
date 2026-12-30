import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ALLOWED_VARS, STRINGS, createI18n, placeholdersOf } from "../i18n/strings";

const en = STRINGS.en;
const de = STRINGS.de;

/** Texts that are the same in both languages on purpose (names, symbols). */
const SAME_ON_PURPOSE = new Set([
  "lang.name.en",
  "unit.kaltmiete",
  "unit.nebenkosten",
  "unit.warmmiete",
  "lang.name.de",
  "lang.short.en",
  "lang.short.de",
  "theme.clay",
  "theme.nordic",
  "theme.gloss",
  "theme.neon",
  "listing.portal.immoscout24",
  "listing.portal.kleinanzeigen",
]);

describe("UI strings: English and German files", () => {
  it("have exactly the same keys", () => {
    const onlyEn = Object.keys(en).filter((k) => !(k in de));
    const onlyDe = Object.keys(de).filter((k) => !(k in en));
    expect({ onlyEn, onlyDe }).toEqual({ onlyEn: [], onlyDe: [] });
  });

  it("only use placeholders the code supplies, and the same ones in both languages", () => {
    const allowed = new Set<string>(ALLOWED_VARS);
    for (const [lang, table] of [
      ["en", en],
      ["de", de],
    ] as const) {
      for (const [key, text] of Object.entries(table)) {
        for (const name of placeholdersOf(text)) {
          expect(allowed.has(name), `${lang}:${key} uses {${name}}`).toBe(true);
        }
      }
    }
    for (const key of Object.keys(en)) {
      expect(placeholdersOf(de[key] ?? "").sort(), key).toEqual(
        placeholdersOf(en[key] ?? "").sort(),
      );
    }
  });

  it("leave no German text identical to the English one by accident", () => {
    const same = Object.keys(en).filter((k) => en[k] === de[k] && !SAME_ON_PURPOSE.has(k));
    expect(same).toEqual([]);
  });

  it("use the formal Sie in German: no du-forms", () => {
    const du = /\b(du|dein|deine|deinen|deinem|deiner|deines|dich|dir)\b/i;
    for (const [key, text] of Object.entries(de)) {
      expect(text, key).not.toMatch(du);
    }
  });

  it("contain no em dashes", () => {
    for (const table of [en, de]) {
      for (const [key, text] of Object.entries(table)) expect(text, key).not.toContain("\u2014");
    }
  });

  it("every literal key used in the source exists in English", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "test") walk(full);
        } else if (/\.tsx?$/.test(entry.name)) files.push(full);
      }
    };
    walk(resolve("src"));
    const missing: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/\b(?:t|tn)\(\s*"([a-zA-Z0-9.-]+)"/g)) {
        const key = m[1] ?? "";
        const found = key in en || Object.keys(en).some((k) => k.startsWith(`${key}.`));
        if (!found) missing.push(`${file}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe("createI18n", () => {
  it("falls back to English when a German key is missing, and to the key itself last", () => {
    const tables = { en: { a: "English only", b: "Both" }, de: { b: "Beide" } };
    const i18n = createI18n("de", tables);
    expect(i18n.t("a")).toBe("English only");
    expect(i18n.t("b")).toBe("Beide");
    expect(i18n.t("nope")).toBe("nope");
    expect(i18n.has("a")).toBe(false);
  });

  it("fills placeholders and leaves unknown ones visible", () => {
    const i18n = createI18n("de");
    expect(i18n.t("motion.label", { state: "an" })).toBe("Bewegung: an");
    expect(i18n.t("motion.label")).toBe("Bewegung: {state}");
  });

  it("picks plural forms by the language's rules", () => {
    const tables = {
      en: { x: "{n} things", "x.one": "{n} thing", "x.other": "{n} things" },
      de: { "x.one": "{n} Ding", "x.other": "{n} Dinge" },
    };
    expect(createI18n("de", tables).tn("x", 1)).toBe("1 Ding");
    expect(createI18n("de", tables).tn("x", 5)).toBe("5 Dinge");
  });

  it("formats numbers the way the language writes them", () => {
    expect(createI18n("de").num(4.5)).toBe("4,5");
    expect(createI18n("en").num(4.5)).toBe("4.5");
  });
});
