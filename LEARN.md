# What this project teaches

_Stub from the setup card (APF-01). It grows with each card._

## Setup lessons

- **Start with the shared parts.** Themes, language files and the leak guard come first, so nothing has to be bolted on later.
- **Static by default.** Motion is off until the visitor turns it on, and the system's reduced-motion setting always wins.
- **Text lives in files.** Every sentence is a key in `de.json` and `en.json`, so tests can check that both languages stay in step.
- **A style rule can be a test.** German uses the formal Sie, so a test fails if a du-form slips in.
- **Saved data is never wiped.** Unreadable values are copied to a backup key before anything is replaced.

## Form model (APF-02)

- **One schema per step.** Step 1 (personal details: first name, last name, email, phone) and step 2 (income bracket) each have their own Zod schema in `src/form/`. The combined application schema is built from the two, so a rule is written once. Later cards can ask "is this step valid?" on its own: the skip-ahead guard (APF-03) and the review's submit gate (APF-06) need exactly that, without re-checking the whole form.
- **Error codes, not sentences.** The schemas return codes such as `required` or `invalidEmail`, keyed by field. The German and English messages live in `de.json` and `en.json` under `errors.<field>.<code>`, so a new language is a translation, not a schema change. A test checks that every code a field can produce has a message in both languages.
- **Progress counts valid fields, not filled ones.** The original added 20% for every field that was not empty, so "abc" as an email moved the ring. `progressPercent` checks each of the five fields with its own schema and adds 20% only when that field is valid.
- **Brackets are data.** The five income brackets live in `src/data/income-brackets.json` and are checked with Zod (five entries, unique ids, no gaps or overlaps). Changing a bracket is a data edit.

## Step shell and the URL (APF-03)

- **The URL is part of the state.** The current step lives in `?step=details|income|review`. Each move uses `history.pushState`, and a `popstate` listener reads the address again, so the browser's back and forward buttons work without any extra code. The original let anyone open `/summary` directly.
- **One pure guard.** `resolveStep(requested, draft)` in `src/form/steps.ts` is the only place that decides which step may be shown. An unknown or missing value gives the first step, and a step beyond the first incomplete one gives that incomplete step. It is pure, so a table of cases tests it without a browser. The hook runs every address through it: the typed address on load, history entries, and the Next button.
- **Rewrite, do not just redirect.** When the guard changes the step, the address bar is fixed with `replaceState`, so the URL always matches what is on screen and the blocked address does not stay in history.
- **Focus follows the step.** A single-page app does not reload, so a keyboard or screen reader user would stay on the old button. After every step change the heading (`tabindex="-1"`) takes focus, and it reads "Step 2 of 3: Income". It does not take focus on first load, so the skip link and the page start still work.
- **Status is text.** The stepper writes "current", "done", "open" or "locked" next to each step, so colour is never the only signal. Locked steps are plain text, not disabled buttons, so there is nothing to tab to.

## Practice

- **APF-02:** add a sixth income bracket to `src/data/income-brackets.json` and run `npm test`. Read which check in `IncomeBracketsSchema` fails and why. Put it back afterwards.
- **APF-01:** change `DEFAULT_THEME` in `src/lib/prefs.ts`, then find which tests fail and why. Put it back afterwards.
- **APF-03:** in `src/test/steps.test.ts`, change `isStepReachable` so any step is reachable and run `npm test`. See which guard cases fail, then put it back.
