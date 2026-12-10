# Tenant Application

An accessible, bilingual tenant application flow for the fictional landlord **Demo Wohnen GmbH**. It is a rebuild of an older, unlabelled form: this version is meant to have real labels, validation, saved drafts and a URL that cannot skip steps. Built with Vite, React 19, strict TypeScript and Zod.

> Demo Wohnen GmbH is made up. Nothing you type is sent anywhere, and there are no real data in this repository.

**Status:** setup (APF-01), the form model (APF-02) and the step shell (APF-03) are done, steps 1 and 2 (APF-04, APF-05) have their forms, and the review step (APF-06) shows every answer with an Edit button per section and a demo send. The progress ring (APF-07) is in too. Autosave and deploy come in the next cards. There is no live site yet.

## What is in it so far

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

## Run it locally

```bash
npm install
npm run dev
```

Checks: `npm run guard`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

## Notes

- `src/theme/universal.css` is a shared token copy. Keep it byte-identical to the source file rather than editing it here.
- The fonts in `src/theme/fonts/` are under the SIL Open Font License 1.1 (see `LICENSES.md` there).
- What was learned while building this is in [LEARN.md](LEARN.md).

## Licence

MIT, see [LICENSE](LICENSE).
