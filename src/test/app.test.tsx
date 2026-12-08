import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";

function mockReducedMotion(on: boolean) {
  const original = window.matchMedia;
  window.matchMedia = ((q: string) => ({
    matches: on && q.includes("prefers-reduced-motion"),
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as never;
  return () => {
    window.matchMedia = original;
  };
}

describe("App shell", () => {
  it("opens in German with Gloss, dark and static motion", () => {
    render(<App />);
    const root = document.documentElement;
    expect(root.lang).toBe("de");
    expect(root.dataset.theme).toBe("gloss");
    expect(root.dataset.scheme).toBe("dark");
    expect(root.dataset.motion).toBe("static");
    expect(
      screen.getByRole("heading", { level: 1, name: "Bewerbung um eine Mietwohnung" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("Demo Wohnen GmbH");
  });

  it("switches language, remembers it and keeps the page language in step", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await user.click(screen.getByRole("button", { name: "English" }));
    expect(document.documentElement.lang).toBe("en");
    expect(
      screen.getByRole("heading", { level: 1, name: "Apply for a rental home" }),
    ).toBeInTheDocument();
    unmount();
    render(<App />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Apply for a rental home" }),
    ).toBeInTheDocument();
  });

  it("changes theme and light/dark, and offers no high-contrast option", async () => {
    const user = userEvent.setup();
    render(<App />);
    const picker = screen.getByRole("combobox", { name: "Farbthema" });
    expect(Array.from((picker as HTMLSelectElement).options).map((o) => o.text)).toEqual([
      "Clay",
      "Nordic",
      "Gloss",
      "Neon (optional)",
    ]);
    await user.selectOptions(picker, "nordic");
    await user.click(screen.getByRole("button", { name: "Hell" }));
    expect(document.documentElement.dataset.theme).toBe("nordic");
    expect(document.documentElement.dataset.scheme).toBe("light");
    expect(screen.queryByText(/kontrast|contrast/i)).toBeNull();
  });

  it("has a motion toggle next to the theme switch that starts off and can be turned on", async () => {
    const user = userEvent.setup();
    render(<App />);
    const toggle = screen.getByRole("button", { name: /Bewegung: aus/ });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(toggle.parentElement).toContainElement(
      screen.getByRole("combobox", { name: "Farbthema" }),
    );
    await user.click(toggle);
    expect(document.documentElement.dataset.motion).toBe("animated");
    expect(screen.getByRole("button", { name: /Bewegung: an/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("forces static motion and locks the toggle when reduced motion is requested", () => {
    localStorage.setItem(
      "tenant-application.prefs",
      JSON.stringify({ version: 1, theme: "gloss", scheme: "dark", motion: "animated" }),
    );
    const restore = mockReducedMotion(true);
    render(<App />);
    expect(document.documentElement.dataset.motion).toBe("static");
    expect(screen.getByRole("button", { name: /Bewegung: aus/ })).toBeDisabled();
    restore();
  });
});
