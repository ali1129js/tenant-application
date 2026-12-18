import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import incomeBrackets from "../data/income-brackets.json";
import { DRAFT_KEY } from "../lib/draft-storage";
import { DETAILS_FIELDS, validateDetailsStep } from "../form/details";
import { validateIncomeStep } from "../form/income";
import { STEP_IDS } from "../form/steps";
import { LANG_KEY, LANGS } from "../i18n/lang";
import type { Lang } from "../i18n/lang";
import { STRINGS } from "../i18n/strings";
import { SCHEMES, THEMES } from "../lib/prefs";
import { VALID_ADDRESS, VALID_DETAILS } from "./fixtures";

function text(lang: Lang, key: string): string {
  const value = STRINGS[lang][key];
  if (value === undefined) throw new Error("Missing string: " + lang + " " + key);
  return value;
}

const keysOf = (lang: Lang, prefix: string) =>
  Object.keys(STRINGS[lang])
    .filter((k) => k.startsWith(prefix))
    .sort();

/** Every error code the validators can really produce, found by running them on bad input. */
function producedErrorKeys(): string[] {
  const samples = ["", "a".repeat(300), "123", "x", "12", "bogus"];
  const keys = new Set<string>();
  for (const sample of samples) {
    const details = validateDetailsStep({
      firstName: sample,
      lastName: sample,
      email: sample,
      phone: sample,
      street: sample,
      houseNumber: sample,
      postalCode: sample,
      city: sample,
    });
    const income = validateIncomeStep({ incomeBracket: sample });
    for (const [field, code] of [
      ...Object.entries(details.errors),
      ...Object.entries(income.errors),
    ]) {
      keys.add("errors." + field + "." + String(code));
    }
  }
  return [...keys].sort();
}

/** The keys the code builds from a list (ids, steps, fields) instead of writing them out. */
function expectedDynamicKeys(): Record<string, string[]> {
  return {
    "errors.": producedErrorKeys(),
    "income.bracket.": incomeBrackets.map((b) => b.labelKey.en).sort(),
    "flow.step.": STEP_IDS.map((s) => "flow.step." + s).sort(),
    "flow.status.": ["current", "done", "open", "locked"].map((s) => "flow.status." + s).sort(),
    "form.label.": DETAILS_FIELDS.map((f) => "form.label." + f).sort(),
    "form.hint.": ["email", "phone", "street", "postalCode"].map((f) => "form.hint." + f).sort(),
    "review.edit.": ["details", "income"].map((s) => "review.edit." + s).sort(),
    "theme.": THEMES.map((t) => "theme." + t)
      .concat("theme.label")
      .sort(),
    "scheme.": SCHEMES.map((s) => "scheme." + s)
      .concat("scheme.label")
      .sort(),
    "lang.name.": LANGS.map((l) => "lang.name." + l).sort(),
    "lang.short.": LANGS.map((l) => "lang.short." + l).sort(),
  };
}

describe("UI strings cover every key the code builds from a list", () => {
  for (const [prefix, expected] of Object.entries(expectedDynamicKeys())) {
    it("has exactly the " + prefix + " keys the code can ask for, in both languages", () => {
      for (const lang of LANGS) {
        expect({ lang, keys: keysOf(lang, prefix) }).toEqual({ lang, keys: expected });
      }
    });
  }

  it("has no key that nothing uses", () => {
    const dynamicPrefixes = Object.keys(expectedDynamicKeys());
    const sources: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "test" && entry.name !== "fonts") walk(full);
        } else if (/\.tsx?$/.test(entry.name)) sources.push(readFileSync(full, "utf8"));
      }
    };
    walk(resolve("src"));
    const code = sources.join("\n");
    const unused = Object.keys(STRINGS.en).filter((key) => {
      if (dynamicPrefixes.some((p) => key.startsWith(p))) return false;
      if (key === "app.noscript") return false; // used by index.html, checked below
      const base = key.replace(/\.(one|other)$/, "");
      return !code.includes('"' + base + '"');
    });
    expect(unused).toEqual([]);
  });
});

describe("index.html", () => {
  it("shows the no-JavaScript notice in German and English, worded like the string files", () => {
    const html = readFileSync(resolve("index.html"), "utf8");
    const notice = /<noscript>([^<]*)<\/noscript>/.exec(html)?.[1];
    expect(notice).toBe(text("de", "app.noscript") + " " + text("en", "app.noscript"));
  });
});

const NAMES = {
  de: { switchTo: "Deutsch" },
  en: { switchTo: "English" },
} as const;

async function pickLanguage(user: ReturnType<typeof userEvent.setup>, lang: Lang) {
  if (lang !== "de") await user.click(screen.getByRole("button", { name: NAMES[lang].switchTo }));
}

describe.each(LANGS)("the whole flow in %s", (lang) => {
  it("happy path: details, income, review, demo send", async () => {
    const user = userEvent.setup();
    render(<App />);
    await pickLanguage(user, lang);
    expect(document.documentElement.lang).toBe(lang);

    for (const field of DETAILS_FIELDS) {
      await user.type(
        screen.getByLabelText(text(lang, "form.label." + field)),
        ({ ...VALID_DETAILS, ...VALID_ADDRESS } as Record<string, string>)[field] ?? "",
      );
    }
    await user.click(screen.getByRole("button", { name: text(lang, "flow.next") }));
    await user.click(screen.getByLabelText(text(lang, "income.bracket.2500to3500")));
    await user.click(screen.getByRole("button", { name: text(lang, "flow.next") }));
    expect(window.location.search).toBe("?step=review");
    await user.click(screen.getByRole("button", { name: text(lang, "review.submit") }));
    expect(screen.getByRole("status")).toHaveTextContent(text(lang, "review.sent.title"));
  });

  it("error path: an empty first step shows the summary and the message, and focuses the field", async () => {
    const user = userEvent.setup();
    render(<App />);
    await pickLanguage(user, lang);
    await user.click(screen.getByRole("button", { name: text(lang, "flow.next") }));
    expect(screen.getByText(text(lang, "form.summary.title"))).toBeVisible();
    expect(
      screen.getByRole("link", { name: text(lang, "errors.firstName.required") }),
    ).toBeVisible();
    expect(screen.getByLabelText(text(lang, "form.label.firstName"))).toHaveFocus();
    expect(window.location.search).toBe("?step=details");
  });
});

describe("switching the language", () => {
  it("keeps what was typed, the saved draft and the step, and remembers the choice", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await user.type(screen.getByLabelText("Vorname"), "Erika");
    await user.type(screen.getByLabelText("E-Mail-Adresse"), "erika@example");
    await user.click(screen.getByRole("button", { name: "Weiter" }));
    expect(
      screen.getByRole("link", { name: text("de", "errors.lastName.required") }),
    ).toBeVisible();

    await user.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByLabelText("First name")).toHaveValue("Erika");
    expect(screen.getByLabelText("Email address")).toHaveValue("erika@example");
    expect(window.location.search).toBe("?step=details");
    expect(
      screen.getByRole("link", { name: text("en", "errors.lastName.required") }),
    ).toBeVisible();
    expect(localStorage.getItem(LANG_KEY)).toBe('"en"');
    expect(document.documentElement.lang).toBe("en");

    await user.click(screen.getByRole("button", { name: "Deutsch" }));
    expect(screen.getByLabelText("Vorname")).toHaveValue("Erika");
    expect(document.documentElement.lang).toBe("de");

    // The saved draft is not touched by the language, and a reload keeps both.
    unmount();
    render(<App />);
    expect(screen.getByLabelText("Vorname")).toHaveValue("Erika");
    expect(localStorage.getItem(DRAFT_KEY)).not.toContain('"en"');
  });
});
