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

## Step 1: personal details (APF-04)

- **A label is not a placeholder.** Every input has a visible `<label for>` that stays on screen while typing. The `type` and `autocomplete` values (`email`, `tel`, `given-name`, `family-name`) let browsers and password managers fill the field, and `noValidate` on the form turns off the browser's own error bubbles, so there is one set of messages, ours.
- **The message belongs to the field.** An error is a `<p>` with an id, and the input points to it with `aria-describedby` and is marked `aria-invalid`. Focusing the field then reads the label, the state and the message in one go. A hint ("For example name@example.com") is joined to the same attribute, so both are read.
- **Errors appear late, then stay current.** Nothing is shown while the visitor is still typing a field for the first time. Errors show after Next, or after leaving a field once it was touched, and then update live, so a fixed error disappears as soon as the value is valid.
- **Summary plus focus, but each error is heard once.** After a failed Next the summary at the top lists every error as a link to its field, and focus goes to the first field with an error. Focus does not go to the summary, because the field already reads its own message. Focus moves in an effect after the render, so the error text is in the page by the time the field is focused. The summary waits for Next, so the layout does not jump while the visitor tabs through.
- **Values live in the draft, not in the step.** The step reads and writes the shared draft, so going Back and Next again keeps what was typed. Messages come from the APF-02 codes through `errorMessageKey`, so the German and English text switch in place.

## Step 2: income bracket (APF-05)

- **One question, one fieldset.** The five radios sit in a `<fieldset>` with a `<legend>`, so a screen reader announces "Monatliches Nettoeinkommen des Haushalts" before each option. The fieldset also carries `role="radiogroup"`, because `aria-invalid` and `aria-required` are allowed on a radiogroup but not on a single radio.
- **Native radios do the keyboard work.** All five share one `name`, so Tab enters the group once and the arrow keys move and select. No custom key handling is needed, and a test checks it.
- **Options come from data.** The component maps over `INCOME_BRACKETS` and takes each label from the i18n file through the bracket's `labelKey`. Changing, adding or translating a bracket never touches the component.
- **The error describes the group.** The message is linked to the fieldset with `aria-describedby`. On a failed Next, focus goes to the first radio, which is the first thing inside the group, so the legend and the error are read together. There is no summary here: with a single field it would repeat the message.
- **Back loses nothing.** The chosen bracket lives in the shared draft, so Back to details and Next again shows the same selection.

## Step 3: review with edit (APF-06)

- **A summary is a definition list.** Each answer is a `<dt>` (the label) and a `<dd>` (the value) inside a `<dl>`, one list per step, so a screen reader announces the pairs and the number of items. Each list sits in a `<section>` named by its heading.
- **The button name says what it changes.** Several buttons all reading "Edit" are indistinguishable in a list of buttons, so each one has an `aria-label` such as "Edit personal details". The visible word "Edit" is part of that name, so voice control ("click Edit") still works.
- **Edit works on a copy.** `EditStep` keeps its own copy of the draft in state and hands it back only on Save. Cancel, the browser's back button and a reload all just drop the copy, so the saved answers cannot be half changed. That is simpler than undoing edits afterwards.
- **The URL says it is an edit.** `?step=details&edit=1` is run through the same pure guard as the step (`resolveView`). The flag counts only on a step with fields and only once both steps are valid, so a pasted address cannot open an edit on an empty form.
- **Ending an edit replaces the history entry.** Save and Cancel use `replaceState`, so the back button goes to where the visitor was before the review, not into a finished edit.
- **The send button explains itself.** It is disabled until `validateApplication` passes, and a visible sentence, linked with `aria-describedby`, says why. After sending, the button is replaced by a `role="status"` box that takes focus, so nothing is lost when the focused button disappears.
- **A made-up reference, honestly.** `makeDemoReference` gives `DEMO-` plus six characters without look-alikes (no 0/O or 1/I/L). It is random, tied to nothing, and nothing is sent: a test spies on `fetch`.

## Progress ring (APF-07)

- **A ring is a progress bar in a different shape.** The wrapper has `role="progressbar"`, `aria-valuemin`, `aria-valuemax`, `aria-valuenow` and a name. `aria-valuetext` carries the words ("2 of 5 fields valid"), because a screen reader would otherwise read only "40". The SVG is `aria-hidden`: it repeats what the attributes already say.
- **The arc is one dash.** The circle's outline is dashed with a single dash as long as the circumference, and `stroke-dashoffset` hides the part that is not done. `ringOffset(percent)` is a pure function, so a test can check 0, 40 and 100 without looking at pixels.
- **The ring counts valid fields.** It reads `progressPercent`, so "abc" in the email field does not move it. While an edit is open from the review the ring shows the saved answers, because the edit works on its own copy.
- **Motion is opt-in in CSS.** The arc has no transition by default. Only `[data-motion="animated"]` adds one, and the reduced-motion media query removes it again with `!important`. A test reads the stylesheet for both rules.
- **Check contrast of graphics too.** Text needs 4.5:1, but the arc is a graphic that carries meaning and needs 3:1 against what is next to it. A test computes it for the arc on the card and on the track in all eight theme and light/dark pairs. It first failed for Gloss light, where the `--border` colour I had picked for the track was as dark as the arc, so the track now uses `--surface-2`.
- **Above on phones, beside on desktop with one DOM order.** The ring comes first in the page, so a grid with two columns puts it on the left on desktop and one column puts it on top on phones, with no reordering tricks that would confuse the keyboard order.

## Practice

- **APF-02:** add a sixth income bracket to `src/data/income-brackets.json` and run `npm test`. Read which check in `IncomeBracketsSchema` fails and why. Put it back afterwards.
- **APF-01:** change `DEFAULT_THEME` in `src/lib/prefs.ts`, then find which tests fail and why. Put it back afterwards.
- **APF-03:** in `src/test/steps.test.ts`, change `isStepReachable` so any step is reachable and run `npm test`. See which guard cases fail, then put it back.
- **APF-04:** in `src/components/TextField.tsx`, remove `aria-describedby` and run `npm test`. See which tests catch it, then put it back.
- **APF-05:** edit one `labelKey` in `src/data/income-brackets.json` to a key that does not exist, and watch which test notices. Put it back afterwards.
- **APF-06:** in `src/form/steps.ts`, remove the `reviewReachable` check from `resolveView` and run `npm test`. Read which edit tests fail, and why a typed `?edit=1` on an empty form matters.
- **APF-07:** in `src/index.css`, change `.ring-track` to `stroke: var(--border)` and run `npm test`. See which theme fails the contrast check, then put it back.
