// Real-browser overflow check (APF-15). jsdom has no layout, so a page that grows wider than the
// screen is invisible to the unit tests. This script drives the built app in Chrome and fails when
// the page scrolls sideways (scrollWidth > clientWidth) at 1280 px and 390 px, on all three steps,
// with the error states shown, and on the demo confirmation, in the Gloss theme in light and dark.
//
// Runs in CI as the `e2e` job in .github/workflows/ci.yml (the runner's Chrome), and locally with:
//   npm run build && npm run e2e
// It starts `vite preview` on the existing build itself and stops it at the end, also on failure.
// Needs a Chrome binary (CHROME, default /usr/bin/google-chrome). APP_URL skips starting the server.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");

const PORT = 4173;
const URL_ = process.env.APP_URL ?? `http://127.0.0.1:${PORT}/tenant-application/`;
const WIDTHS = [1280, 390];
const SCHEMES = ["light", "dark"];
const PREFS_KEY = "tenant-application.prefs";

let server;
function stopServer() {
  if (server && server.exitCode === null) {
    // npx may hand the signal on late, so stop the whole process group.
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {
      server.kill("SIGTERM");
    }
  }
}
process.on("exit", stopServer);
process.on("SIGINT", () => process.exit(130));
process.on("SIGTERM", () => process.exit(143));

async function ensureServer() {
  if (process.env.APP_URL) return;
  server = spawn(
    "npx",
    ["vite", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
    {
      detached: true,
      stdio: "ignore",
    },
  );
  let up = false;
  for (let i = 0; i < 50 && !up; i += 1) {
    try {
      up = (await fetch(URL_)).ok;
    } catch {
      up = false;
    }
    if (!up) await new Promise((resolve) => setTimeout(resolve, 200));
  }
  if (!up) {
    console.error(`vite preview did not start on ${URL_}. Run npm run build first.`);
    process.exit(1);
  }
}

await ensureServer();
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/usr/bin/google-chrome",
  args: ["--no-sandbox"],
});
const problems = [];
let checks = 0;

async function check(page, label) {
  checks += 1;
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  if (scrollWidth > clientWidth) {
    problems.push(`${label}: scrollWidth ${scrollWidth} > clientWidth ${clientWidth}`);
  }
}

async function next(page) {
  await page.getByRole("button", { name: "Weiter" }).click();
}

async function run(scheme, width) {
  const where = `gloss-${scheme}-${width}`;
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.addInitScript(
    ([key, value]) => localStorage.setItem(key, value),
    [PREFS_KEY, JSON.stringify({ version: 1, theme: "gloss", scheme, motion: "static" })],
  );
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(`${where}: pageerror ${error.message}`));
  await page.goto(URL_ + "?step=details", { waitUntil: "networkidle" });
  if ((await page.evaluate(() => document.documentElement.dataset.scheme)) !== scheme) {
    problems.push(`${where}: scheme not applied`);
  }

  await check(page, `${where} step 1`);
  await next(page); // empty form: every error shows
  await check(page, `${where} step 1 with errors`);
  await page.getByLabel("Vorname").fill("Erika");
  await page.getByLabel("Nachname").fill("Mustermann");
  await page.getByLabel("E-Mail-Adresse").fill("erika@example.com");
  await page.getByLabel("Telefonnummer").fill("+49 30 1234567");
  await page.getByLabel("Straße").fill("Beispielstraße");
  await page.getByLabel("Hausnummer").fill("12a");
  await page.getByLabel("Postleitzahl").fill("10115");
  await page.getByLabel("Ort", { exact: true }).fill("Berlin");
  await next(page);
  await check(page, `${where} step 2`);
  await next(page); // no income chosen: the group error shows
  await check(page, `${where} step 2 with errors`);
  await page.getByRole("radio").first().check();
  await next(page);
  await check(page, `${where} step 3`);
  await page.getByRole("button", { name: "Demo-Antrag senden" }).click();
  await page.getByRole("status").filter({ hasText: "DEMO-" }).waitFor();
  await check(page, `${where} confirmation`);
  await context.close();
}

try {
  for (const width of WIDTHS) for (const scheme of SCHEMES) await run(scheme, width);
} finally {
  await browser.close();
}
console.log(`${checks} overflow checks (${WIDTHS.join(", ")} px, Gloss ${SCHEMES.join("/")})`);
console.log(problems.length ? `PROBLEMS:\n${problems.join("\n")}` : "e2e: no overflow");
process.exit(problems.length ? 1 : 0);
