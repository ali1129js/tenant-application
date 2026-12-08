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

## Practice

- **APF-02:** add a sixth income bracket to `src/data/income-brackets.json` and run `npm test`. Read which check in `IncomeBracketsSchema` fails and why. Put it back afterwards.
- **APF-01:** change `DEFAULT_THEME` in `src/lib/prefs.ts`, then find which tests fail and why. Put it back afterwards.
