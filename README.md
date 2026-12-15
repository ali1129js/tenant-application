# Tenant Application

An accessible, bilingual tenant application flow for the fictional landlord **Demo Wohnen GmbH**. It is a rebuild of an older, unlabelled form: this version is meant to have real labels, validation, saved drafts and a URL that cannot skip steps. Built with Vite, React 19, strict TypeScript and Zod.

> Demo Wohnen GmbH is made up. Nothing you type is sent anywhere, and there are no real data in this repository.

**Live:** https://ali1129js.github.io/tenant-application/

![Review step in English, Gloss dark, desktop](docs/screenshots/02-review-en-gloss-dark-1280.png)

**Status:** the whole flow works end to end (details, income, review with edit, demo send, autosaved draft, start over) and is deployed on GitHub Pages. How it was built, step by step, is in [LEARN.md](LEARN.md).

## What is in it

- Shared themes: Clay, Nordic, Gloss, and Neon labelled optional, each in light and dark. There is no high-contrast theme. First-time visitors get Gloss in dark.
- A motion toggle next to the theme controls. Motion is static by default, and `prefers-reduced-motion` forces static and locks the toggle.
- German by default, with an EN/DE switch. UI text is in `src/i18n/de.json` and `src/i18n/en.json`, parsed with Zod. The German text uses the formal **Sie**; a test rejects du-forms.
- Choices are saved in the browser under `tenant-application.prefs` and `tenant-application.lang`. Unreadable values are backed up, never wiped.
- A leak guard (`npm run guard`) that fails on forbidden names and key-shaped values, run in CI.

- The form model (APF-02): a Zod schema per step, `detailsStepSchema` (first name, last name, email, phone) and `incomeStepSchema` (one of five income brackets), plus the combined `applicationSchema`. They return error codes keyed by field, and the German and English messages are in the i18n files. `progressPercent(draft)` gives 0 to 100 in steps of 20%, counting only **valid** fields. The five income brackets are in `src/data/income-brackets.json`, checked with Zod.
- The step shell (APF-03): three steps (details, income, review) with a stepper that marks current, done, open and locked steps. The step is in `?step=`, every move adds a history entry, and back and forward restore it. `resolveStep` sends a visitor who asks for a step too far ahead to the first incomplete step. The step heading takes focus on every step change. A demo notice shows on every step.
- Step 1 (APF-04): first name, last name, email and phone, each with a visible label and the right `type` and `autocomplete`. Errors show after Next (and after blur once a field was touched), next to the field, linked with `aria-describedby` and marked `aria-invalid`. An error summary lists them as links, and focus goes to the first field with an error. Typed values stay in the draft when moving between steps.
- Step 2 (APF-05): a fieldset with the legend "Monatliches Nettoeinkommen des Haushalts" and one radio per bracket, rendered from `src/data/income-brackets.json`. A missing choice shows an error linked to the group with `aria-describedby`, and focus goes to the first radio. Back to details keeps the choice.
- Step 3 (APF-06): the review lists the details and the income bracket in definition lists. Each section has an Edit button with a full accessible name ("Edit personal details"). Edit opens that step with `?edit=1`; Save returns to the review with the change, Cancel returns without changing anything. "Send demo application" is enabled only when both steps are valid and shows a local confirmation with a made-up reference number. Nothing is sent anywhere.
- Progress ring (APF-07): an SVG ring beside the form on desktop and above it on phones, with the text "2 of 5 fields valid". It is a `progressbar` with `aria-valuenow` from `progressPercent`, so it counts only valid fields. It animates only when the motion toggle is on and never under reduced motion, and its colours come from the theme tokens.
- Draft autosave (APF-08): answers are saved in this browser after a short pause, under a versioned key (`tenant-application.draft.v1`). An older shape (version 0) is migrated on load, and an unreadable value is copied to a backup key before anything is replaced. A draft is deleted only after a confirm step.
- Start over (APF-13): after the demo send, the confirmation offers "Start a new application". It empties the form, drops the saved draft and the made-up reference, and returns to step 1 with focus on the heading. The send itself also drops the saved draft, so a reload does not bring it back.
- Tests for every UI string in both languages (APF-09), axe on every step and state in Gloss light and dark, plus a keyboard-only flow (APF-10), and a real-browser overflow check in CI (APF-15).

## Screenshots

Gloss theme, dark and light, German and English. The first two are 1280 px wide, the last three 390 px.

|                                                                                              |                                                                                                                   |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| ![Step 1 in German, Gloss dark, desktop](docs/screenshots/01-details-de-gloss-dark-1280.png) | ![Step 2 with an error in German, Gloss light, desktop](docs/screenshots/03-income-error-de-gloss-light-1280.png) |

| 390 px: errors (DE, dark)                                                                                   | 390 px: review (EN, dark)                                                                | 390 px: confirmation (EN, light)                                                                       |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| ![Step 1 with errors, German, Gloss dark, 390 px](docs/screenshots/04-details-errors-de-gloss-dark-390.png) | ![Review, English, Gloss dark, 390 px](docs/screenshots/05-review-en-gloss-dark-390.png) | ![Confirmation, English, Gloss light, 390 px](docs/screenshots/06-confirmation-en-gloss-light-390.png) |

## Run it locally

```bash
npm install
npm run dev
```

Checks: `npm run guard`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. The browser check `npm run e2e` needs Chrome (set `CHROME` if it is not at `/usr/bin/google-chrome`) and a build first.

## Deploy

Pushes to `main` run `.github/workflows/pages.yml`: it repeats the checks and then publishes `dist` to GitHub Pages under `/tenant-application/` (the Vite `base`). `ci.yml` checks every push and pull request, including the `e2e` job. The step is in the query string (`?step=income`), so a reload always asks Pages for the same `index.html` and no 404 fallback is needed.

## Notes

- `src/theme/universal.css` is a shared token copy. Keep it byte-identical to the source file rather than editing it here.
- The fonts in `src/theme/fonts/` are under the SIL Open Font License 1.1 (see `LICENSES.md` there).
- What was learned while building this is in [LEARN.md](LEARN.md).

## Licence

MIT, see [LICENSE](LICENSE).
