import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(resolve("src/theme/universal.css"), "utf8");

describe("universal theme tokens", () => {
  it("define light and dark for Clay, Nordic, Gloss and Neon", () => {
    for (const theme of ["clay", "nordic", "gloss", "neon"]) {
      for (const scheme of ["light", "dark"]) {
        expect(css, `${theme} ${scheme}`).toContain(
          `[data-theme="${theme}"][data-scheme="${scheme}"]`,
        );
      }
    }
  });

  it("have no high-contrast scheme", () => {
    expect(css).not.toMatch(/\[data-scheme="(?!light"\]|dark"\])/);
    expect(css.toLowerCase()).not.toContain("high-contrast");
  });

  it("keep the 3D card effect and the reduced-motion rule", () => {
    expect(css).toContain("5px 5px 5px 5px #000");
    expect(css).toContain("--card-lift: 15px");
    expect(css).toContain("#375A7F");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });
});
