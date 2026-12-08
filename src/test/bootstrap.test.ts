import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_LANG, LANG_BOOTSTRAP } from "../i18n/lang";
import { DEFAULT_SCHEME, DEFAULT_THEME } from "../lib/prefs";
import { THEME_BOOTSTRAP } from "../theme/apply";

const html = readFileSync(resolve("index.html"), "utf8");

describe("index.html", () => {
  it("carries the exact inline bootstrap scripts, so the first frame is already themed", () => {
    expect(html).toContain(`<script>${THEME_BOOTSTRAP}</script>`);
    expect(html).toContain(`<script>${LANG_BOOTSTRAP}</script>`);
  });

  it("starts in Gloss, dark, static and German", () => {
    expect(html).toContain(
      `<html lang="${DEFAULT_LANG}" data-theme="${DEFAULT_THEME}" data-scheme="${DEFAULT_SCHEME}" data-motion="static">`,
    );
  });

  it("never offers a high-contrast scheme", () => {
    expect(html.toLowerCase()).not.toContain("high-contrast");
    expect(html.toLowerCase()).not.toContain("contrast-more");
  });
});

describe("bootstrap script behaviour", () => {
  function run(stored: Record<string, string>, reduce = false) {
    localStorage.clear();
    for (const [k, v] of Object.entries(stored)) localStorage.setItem(k, v);
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: reduce && q.includes("reduce") })) as never;
    new Function(THEME_BOOTSTRAP)();
    window.matchMedia = original;
    const d = document.documentElement.dataset;
    return { theme: d.theme, scheme: d.scheme, motion: d.motion };
  }

  it("falls back to Gloss, dark and static on a first visit", () => {
    expect(run({})).toEqual({ theme: "gloss", scheme: "dark", motion: "static" });
  });

  it("applies saved choices and ignores invalid ones", () => {
    const saved = JSON.stringify({
      version: 1,
      theme: "nordic",
      scheme: "light",
      motion: "animated",
    });
    expect(run({ "tenant-application.prefs": saved })).toEqual({
      theme: "nordic",
      scheme: "light",
      motion: "animated",
    });
    const junk = JSON.stringify({ theme: "contrast", scheme: "high-contrast", motion: 3 });
    expect(run({ "tenant-application.prefs": junk })).toEqual({
      theme: "gloss",
      scheme: "dark",
      motion: "static",
    });
  });

  it("forces static when the system asks for reduced motion", () => {
    const saved = JSON.stringify({
      version: 1,
      theme: "gloss",
      scheme: "dark",
      motion: "animated",
    });
    expect(run({ "tenant-application.prefs": saved }, true).motion).toBe("static");
  });
});
