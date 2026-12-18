import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { ProgressRing } from "../components/ProgressRing";
import { EMPTY_DRAFT, type ApplicationDraft } from "../form/application";
import { RING_CIRCUMFERENCE, ringOffset } from "../form/ring";
import { I18nProvider } from "../i18n/I18nContext";
import type { Lang } from "../i18n/lang";
import { COMPLETE } from "./fixtures";

const FORTY: ApplicationDraft = { ...EMPTY_DRAFT, firstName: "Erika", lastName: "Mustermann" };

function ring(draft: ApplicationDraft, lang: Lang = "en") {
  render(
    <I18nProvider lang={lang}>
      <ProgressRing draft={draft} />
    </I18nProvider>,
  );
  return screen.getByRole("progressbar");
}

function offsetOf(bar: HTMLElement): number {
  return Number(bar.querySelector(".ring-value")?.getAttribute("stroke-dashoffset"));
}

describe("ProgressRing values and ARIA", () => {
  it.each([
    ["0%", EMPTY_DRAFT, "0", "0 of 9 fields valid"],
    ["22%", FORTY, "22", "2 of 9 fields valid"],
    ["100%", COMPLETE, "100", "9 of 9 fields valid"],
  ])("at %s sets the progressbar attributes and the text", (_label, draft, now, text) => {
    const bar = ring(draft);
    expect(bar).toHaveAccessibleName("Application progress");
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "100");
    expect(bar).toHaveAttribute("aria-valuenow", now);
    expect(bar).toHaveAttribute("aria-valuetext", text);
    expect(bar).toHaveTextContent(text);
    expect(bar).toHaveTextContent(`${now}%`);
  });

  it("draws the arc to match: empty at 0, 78% empty at 22, full at 100", () => {
    expect(offsetOf(ring(EMPTY_DRAFT))).toBeCloseTo(RING_CIRCUMFERENCE, 5);
    document.body.innerHTML = "";
    expect(offsetOf(ring(FORTY))).toBeCloseTo(RING_CIRCUMFERENCE * 0.78, 5);
    document.body.innerHTML = "";
    expect(offsetOf(ring(COMPLETE))).toBeCloseTo(0, 5);
  });

  it("is in German with a space before the percent sign", () => {
    const bar = ring(FORTY, "de");
    expect(bar).toHaveAccessibleName("Fortschritt der Bewerbung");
    expect(bar).toHaveAttribute("aria-valuetext", "2 von 9 Feldern gültig");
    expect(bar).toHaveTextContent("22 %");
  });

  it("counts valid fields only: an invalid email does not move the ring", () => {
    const bar = ring({ ...COMPLETE, email: "abc" });
    expect(bar).toHaveAttribute("aria-valuenow", "89");
  });

  it("hides the drawing from assistive technology", () => {
    const bar = ring(FORTY);
    expect(bar.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("ringOffset", () => {
  it("clamps values outside 0 to 100", () => {
    expect(ringOffset(-20)).toBeCloseTo(RING_CIRCUMFERENCE, 5);
    expect(ringOffset(250)).toBeCloseTo(0, 5);
    expect(ringOffset(50)).toBeCloseTo(RING_CIRCUMFERENCE / 2, 5);
  });
});

describe("ring in the app", () => {
  it("sits before the form panel in the page, so it is above it on a phone", () => {
    window.history.replaceState(null, "", "/?step=details");
    render(<App />);
    const bar = screen.getByRole("progressbar");
    const panel = screen.getByRole("heading", { level: 2 }).closest("section");
    expect(panel).not.toBeNull();
    expect(
      bar.compareDocumentPosition(panel as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("follows the form as the visitor types", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/?step=details");
    render(<App />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    await user.type(screen.getByLabelText(/Vorname/), "Erika");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "11");
    await user.type(screen.getByLabelText(/E-Mail-Adresse/), "abc");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "11");
    await user.type(screen.getByLabelText(/E-Mail-Adresse/), "@example.com");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "22");
  });

  it("stays on the saved answers while an edit is open", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/?step=details&edit=1");
    render(<App initialDraft={COMPLETE} />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    await user.clear(screen.getByLabelText(/Vorname/));
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });
});

describe("ring styling", () => {
  const appCss = readFileSync(resolve("src/index.css"), "utf8");
  const themeCss = readFileSync(resolve("src/theme/universal.css"), "utf8");

  it("animates only when motion is on, and never under reduced motion", () => {
    expect(appCss).toMatch(/\.ring-value\s*\{[^}]*transition:\s*none/);
    expect(appCss).toMatch(
      /\[data-motion="animated"\]\s+\.ring-value\s*\{[^}]*transition:\s*stroke-dashoffset/,
    );
    const reduced = appCss.slice(
      appCss.indexOf("@media (prefers-reduced-motion: reduce) {\n  .ring-value"),
    );
    expect(reduced).toMatch(/transition:\s*none\s*!important/);
  });

  it("uses theme tokens only: no hard-coded colour in the ring rules", () => {
    const rules = appCss.slice(appCss.indexOf("/* Progress ring (APF-07)"));
    expect(rules).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(rules).not.toMatch(/rgba?\(/);
  });

  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (hex: string) => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const ratio = (a: string, b: string) => {
    const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  it.each(["clay", "nordic", "gloss", "neon"].flatMap((t) => [`${t}|light`, `${t}|dark`]))(
    "%s: the arc, the percent text and the caption are at least 3:1 and 4.5:1 on the ring card",
    (key) => {
      const [theme = "", scheme = ""] = key.split("|");
      const start = themeCss.indexOf(`[data-theme="${theme}"][data-scheme="${scheme}"] {`);
      const block = themeCss.slice(start, themeCss.indexOf("}", start));
      const get = (name: string) =>
        block.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})\\s*;`))?.[1];
      const surface = get("surface");
      const arc = get("accent-text");
      const track = get("surface-2");
      const text = get("text");
      expect(surface && arc && track && text, key).toBeTruthy();
      if (!surface || !arc || !track || !text) return;
      expect(ratio(arc, surface), `${key} arc on surface`).toBeGreaterThanOrEqual(3);
      expect(ratio(arc, track), `${key} arc on track`).toBeGreaterThanOrEqual(3);
      expect(ratio(text, surface), `${key} text on surface`).toBeGreaterThanOrEqual(4.5);
    },
  );
});
