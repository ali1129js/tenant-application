# Tenant Application

An accessible, bilingual tenant application flow for the fictional landlord **Demo Wohnen GmbH**. It is a rebuild of an older, unlabelled form: this version is meant to have real labels, validation, saved drafts and a URL that cannot skip steps. Built with Vite, React 19, strict TypeScript and Zod.

> Demo Wohnen GmbH is made up, and there are no real data in this repository. What you type stays in this browser, with one exception: if you turn on address suggestions (off by default), the text in the street field is sent, with the language, to the Photon geocoder by Komoot.

**Live:** https://ali1129js.github.io/tenant-application/

![Review step in English, Gloss dark, desktop](docs/screenshots/02-review-en-gloss-dark-1280.png)

**Status:** the whole flow works end to end (details, income, review with edit, demo send, autosaved draft, start over) and is deployed on GitHub Pages. How it was built, step by step, is in [LEARN.md](LEARN.md).

## What is in it

- Shared themes: Clay, Nordic, Gloss, and Neon labelled optional, each in light and dark. There is no high-contrast theme. First-time visitors get Gloss in dark.
- A motion toggle next to the theme controls. Motion is static by default, and `prefers-reduced-motion` forces static and locks the toggle.
- German by default, with an EN/DE switch. UI text is in `src/i18n/de.json` and `src/i18n/en.json`, parsed with Zod. The German text uses the formal **Sie**; a test rejects du-forms.
- Choices are saved in the browser under `tenant-application.prefs` and `tenant-application.lang`. Unreadable values are backed up, never wiped.
- A leak guard (`npm run guard`) that fails on forbidden names and key-shaped values, run in CI.

- The form model (APF-02): a Zod schema per step, `detailsStepSchema` (first name, last name, email, phone, and since APF-14 street, house number, postal code and city) and `incomeStepSchema` (one of five income brackets), plus the combined `applicationSchema`. They return error codes keyed by field, and the German and English messages are in the i18n files. `progressPercent(draft)` gives the share of **valid** fields as a whole percent (nine fields since APF-14). The five income brackets are in `src/data/income-brackets.json`, checked with Zod.
- The step shell (APF-03): three steps (details, income, review) with a stepper that marks current, done, open and locked steps. The step is in `?step=`, every move adds a history entry, and back and forward restore it. `resolveStep` sends a visitor who asks for a step too far ahead to the first incomplete step. The step heading takes focus on every step change. A demo notice shows on every step.
- Step 1 (APF-04, address added in APF-14): first name, last name, email and phone, plus the home address (street, house number, postal code, city), each with a visible label and the right `type` and `autocomplete`. Errors show after Next (and after blur once a field was touched), next to the field, linked with `aria-describedby` and marked `aria-invalid`. An error summary lists them as links, and focus goes to the first field with an error. Typed values stay in the draft when moving between steps.
- Step 2 (APF-05): a fieldset with the legend "Monatliches Nettoeinkommen des Haushalts" and one radio per bracket, rendered from `src/data/income-brackets.json`. A missing choice shows an error linked to the group with `aria-describedby`, and focus goes to the first radio. Back to details keeps the choice.
- Step 3 (APF-06): the review lists the details and the income bracket in definition lists. Each section has an Edit button with a full accessible name ("Edit personal details"). Edit opens that step with `?edit=1`; Save returns to the review with the change, Cancel returns without changing anything. "Send demo application" is enabled only when both steps are valid and shows a local confirmation with a made-up reference number. The application itself is not sent anywhere.
- Progress ring (APF-07): an SVG ring beside the form on desktop and above it on phones, with the text "2 of 9 fields valid". It is a `progressbar` with `aria-valuenow` from `progressPercent`, so it counts only valid fields. It animates only when the motion toggle is on and never under reduced motion, and its colours come from the theme tokens.
- Draft autosave (APF-08): answers are saved in this browser after a short pause, under a versioned key (`tenant-application.draft.v1`). Older shapes (version 0, and version 1 from before the address) are migrated on load, and version 2 adds the address fields, and an unreadable value is copied to a backup key before anything is replaced. A draft is deleted only after a confirm step.
- Start over (APF-13): after the demo send, the confirmation offers "Start a new application". It empties the form, drops the saved draft and the made-up reference, and returns to step 1 with focus on the heading. The send itself also drops the saved draft, so a reload does not bring it back.
- Address autocomplete (APF-14): step 1 has a "Home address" group. The street field is an ARIA 1.2 combobox. Suggestions from Photon (`https://photon.komoot.io/api/`, OpenStreetMap data) are an opt-in, "Adressvorschläge aktivieren", off by default. When it is on, typing at least 3 characters asks Photon after about 400 ms; a newer request cancels the earlier one with `AbortController`, and at most 5 results are asked for. Only the typed text (`q`), `limit` and `lang` are sent. Arrow keys move through the list, Enter picks, Escape closes and Tab leaves; the number of results is announced in a polite live region. Picking a suggestion fills street, house number, postal code and city, and every field stays editable. Typing by hand always works, also when there are no results or the service is down. A fair-use note and the OpenStreetMap credit are shown near the field.
- Tests for every UI string in both languages (APF-09), axe on every step and state in Gloss light and dark, plus a keyboard-only flow (APF-10), and a real-browser overflow check in CI (APF-15).

### Landlord workspace (?view=landlord)

All landlord data stays local in this browser (IndexedDB), separate from tenant drafts, with schema migrations and zero em dashes in UI text:

- **Properties and units (APF-17, APF-18):** Manage properties (including optional Bundesland and house rules), apartments, rooms, attics, basements and parking spaces, with per-unit rent, Nebenkosten, deposit, furnishing, shared facilities and advertising mode (whole apartment or room by room).
- **Photos and documents (APF-19):** Private documents and listing photos (PDF, JPG, PNG up to 10 MB) validated by file content (magic bytes), with EXIF location stripped from listing photos.
- **Full backup and restore (APF-20):** Versioned JSON backup with SHA-256 checksum covering properties, units, landlord profile, tenancies, contract snapshots, attachments, inventory, handover protocols, files and tenant drafts.
- **Listing generator (APF-21):** Copy-ready German and English listing text for ImmoScout24, Kleinanzeigen and other portals, keeping the exact street address private unless explicitly included.
- **Enquiries, viewings and unit applications (APF-22, APF-23):** Track enquiries and viewings per unit, and accept unit-specific tenant applications via link.
- **Tenancies and conflict checks (APF-24):** Draft and finalise tenancies while blocking overlapping rentals (rooms can run side by side, while a whole apartment cannot overlap with any of its rooms).
- **Nebenkosten and draft annual statement (APF-25):** Record operating-cost bills and calculate a printable draft annual statement.
- **Rental contracts and printing (APF-28):** Landlord profile entered once, versioned German/English templates (`src/data/contract-templates.json`) for whole apartments, furnished rooms and storage, missing-field guard before printing, A4 print stylesheet, immutable contract snapshots frozen on finalisation, retroactive one-time generation for earlier finalised tenancies, and private signed-copy uploads. Every preview and printout shows "Vorlage, keine Rechtsberatung." / "Template, not legal advice."
- **Numbered contract attachments and inventory (APF-27):** Reusable property-level attachments (written text or PDF/image, with a redaction reminder for utility bills), unit and shared-area inventory with optional private photos, selection and reordering per contract with automatic numbering, generated Nebenkosten and inventory attachments synced to contract fields, missing-attachment warnings, and frozen attachment snapshots.
- **Move-in and move-out handover protocols (APF-26):** Room conditions, meter readings, keys, private and shared inventory (pre-filled from APF-27), linked private photos, side-by-side move-in comparison at move-out, A4 printing with signature lines, and a printable § 19 BMG Wohnungsgeberbestätigung for residential move-ins (never offered for storage units).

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
