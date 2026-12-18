import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { App } from "../App";
import { DETAILS_FIELDS } from "../form/details";
import type { Lang } from "../i18n/lang";
import { STRINGS } from "../i18n/strings";
import { SCHEMES } from "../lib/prefs";
import { COMPLETE, DETAILS_ONLY, VALID_ADDRESS, VALID_DETAILS } from "./fixtures";

type User = ReturnType<typeof userEvent.setup>;

function text(lang: Lang, key: string): string {
  const value = STRINGS[lang][key];
  if (value === undefined) throw new Error("Missing string: " + lang + " " + key);
  return value;
}

/**
 * Colour contrast needs real layout and the loaded style sheet, which jsdom does not have.
 * It is covered by tokens.test.ts, which computes the ratios of every theme and scheme.
 */
async function seriousViolations(): Promise<string[]> {
  const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => v.id + " (" + v.impact + "): " + v.nodes.map((n) => n.target.join(" ")).join(", "));
}

async function pickScheme(user: User, scheme: (typeof SCHEMES)[number]) {
  await user.click(screen.getByRole("button", { name: text("de", "scheme." + scheme) }));
  expect(document.documentElement.dataset.scheme).toBe(scheme);
}

async function toDetailsErrors(user: User) {
  await user.click(screen.getByRole("button", { name: text("de", "flow.next") }));
}

function openAt(search: string) {
  window.history.replaceState(null, "", "/" + search);
}

beforeEach(() => {
  // axe probes canvas for icon fonts; jsdom has none and only logs a warning.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

describe("the axe check itself", () => {
  it("does catch a real problem, so a clean result means something", async () => {
    render(<App />);
    const input = document.createElement("input");
    input.type = "text";
    document.body.appendChild(input);
    const found = await seriousViolations();
    expect(found.some((line) => line.startsWith("label"))).toBe(true);
    input.remove();
  });
});

describe.each(SCHEMES)("axe: no serious or critical violations in Gloss %s", (scheme) => {
  beforeEach(() => {
    document.documentElement.dataset.theme = "gloss";
  });

  it("step 1, empty and with errors shown", async () => {
    const user = userEvent.setup();
    render(<App />);
    await pickScheme(user, scheme);
    expect(await seriousViolations()).toEqual([]);
    await toDetailsErrors(user);
    expect(
      screen.getByRole("link", { name: text("de", "errors.firstName.required") }),
    ).toBeVisible();
    expect(await seriousViolations()).toEqual([]);
  });

  it("step 2, empty and with the error shown", async () => {
    const user = userEvent.setup();
    openAt("?step=income");
    render(<App initialDraft={DETAILS_ONLY} />);
    await pickScheme(user, scheme);
    expect(await seriousViolations()).toEqual([]);
    await user.click(screen.getByRole("button", { name: text("de", "flow.next") }));
    expect(await seriousViolations()).toEqual([]);
  });

  it("step 3 (review), its edit screen with an error, and the confirmation", async () => {
    const user = userEvent.setup();
    openAt("?step=review");
    render(<App initialDraft={COMPLETE} />);
    await pickScheme(user, scheme);
    expect(await seriousViolations()).toEqual([]);

    await user.click(screen.getByRole("button", { name: text("de", "review.edit.details") }));
    const first = screen.getByLabelText(text("de", "form.label.firstName"));
    await user.clear(first);
    await user.click(screen.getByRole("button", { name: text("de", "flow.save") }));
    expect(
      screen.getByRole("link", { name: text("de", "errors.firstName.required") }),
    ).toBeVisible();
    expect(await seriousViolations()).toEqual([]);
    await user.click(screen.getByRole("button", { name: text("de", "flow.cancel") }));

    await user.click(screen.getByRole("button", { name: text("de", "review.submit") }));
    expect(screen.getByRole("status")).toHaveTextContent(text("de", "review.sent.title"));
    expect(await seriousViolations()).toEqual([]);
  });

  it("the English version of the first step with errors", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "English" }));
    await user.click(screen.getByRole("button", { name: text("en", "scheme." + scheme) }));
    expect(document.documentElement.dataset.scheme).toBe(scheme);
    await user.click(screen.getByRole("button", { name: text("en", "flow.next") }));
    expect(await seriousViolations()).toEqual([]);
  });
});

/** Press Tab until the element is focused, so a control that Tab cannot reach fails the test. */
async function tabTo(user: User, find: () => HTMLElement, limit = 60) {
  const target = find();
  for (let i = 0; i < limit; i++) {
    if (document.activeElement === target) return;
    await user.tab();
  }
  throw new Error("Tab never reached " + (target.textContent ?? target.id));
}

describe("keyboard only", () => {
  it("completes the flow with Tab, Shift+Tab, arrows and Enter: details, income, review, edit, submit", async () => {
    const user = userEvent.setup();
    render(<App />);
    const de = (key: string) => text("de", key);

    // Step 1: Tab to each field, type, and go on with Enter on the Next button.
    for (const field of DETAILS_FIELDS) {
      const input = screen.getByLabelText(de("form.label." + field));
      await tabTo(user, () => input);
      await user.keyboard(
        ({ ...VALID_DETAILS, ...VALID_ADDRESS } as Record<string, string>)[field] ?? "",
      );
    }
    // Shift+Tab goes back one control, Tab returns.
    await user.tab({ shift: true });
    expect(screen.getByLabelText(de("form.label.postalCode"))).toHaveFocus();
    await user.tab();
    const next = screen.getByRole("button", { name: de("flow.next") });
    await tabTo(user, () => next);
    await user.keyboard("{Enter}");
    expect(window.location.search).toBe("?step=income");
    expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();

    // Step 2: Tab into the radio group, choose with the arrow keys, Enter on Next.
    const radios = screen.getAllByRole("radio");
    await tabTo(user, () => radios[0] as HTMLElement);
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(radios[2]).toBeChecked();
    await tabTo(user, () => screen.getByRole("button", { name: de("flow.next") }));
    await user.keyboard("{Enter}");
    expect(window.location.search).toBe("?step=review");

    // Review: open the income edit, pick another bracket, save.
    await tabTo(user, () => screen.getByRole("button", { name: de("review.edit.income") }));
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Bearbeiten");
    const editRadios = screen.getAllByRole("radio");
    await tabTo(user, () => editRadios.find((r) => (r as HTMLInputElement).checked) as HTMLElement);
    await user.keyboard("{ArrowDown}");
    expect(editRadios[3]).toBeChecked();
    await tabTo(user, () => screen.getByRole("button", { name: de("flow.save") }));
    await user.keyboard("{Enter}");
    expect(window.location.search).toContain("step=review");
    expect(window.location.search).not.toContain("edit=1");

    // Submit with Enter.
    await tabTo(user, () => screen.getByRole("button", { name: de("review.submit") }));
    await user.keyboard("{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent(de("review.sent.title"));
  });

  it("reaches the language, theme, scheme and motion controls and the skip link with Tab", async () => {
    const user = userEvent.setup();
    render(<App />);
    await tabTo(user, () => screen.getByRole("link", { name: text("de", "app.skip") }));
    await tabTo(user, () => screen.getByRole("button", { name: "English" }));
    await tabTo(user, () => screen.getByRole("combobox", { name: text("de", "theme.label") }));
    await tabTo(user, () => screen.getByRole("button", { name: text("de", "scheme.light") }));
    await tabTo(user, () => screen.getByRole("button", { name: /^Bewegung/ }));
  });
});

describe("focus is visible", () => {
  const cssFiles: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".css")) cssFiles.push(full);
    }
  };
  walk(resolve("src"));
  const css = cssFiles.map((f) => readFileSync(f, "utf8")).join("\n");

  it("has a global :focus-visible outline of at least 2px in the focus colour", () => {
    const rule = /(?:^|\n):focus-visible\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toMatch(/outline:\s*([2-9]|\d{2,})px solid var\(--focus\)/);
  });

  it("never switches an outline off", () => {
    expect(css).not.toMatch(/outline:\s*(none|0)\b/);
    expect(css).not.toMatch(/outline-width:\s*0/);
  });

  it("defines the focus colour for every theme and scheme", () => {
    const count = (css.match(/--focus:/g) ?? []).length;
    expect(count).toBeGreaterThanOrEqual(8);
  });
});
