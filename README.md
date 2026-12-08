# Tenant Application

An accessible, bilingual tenant application flow for the fictional landlord **Demo Wohnen GmbH**. It is a rebuild of an older, unlabelled form: this version is meant to have real labels, validation, saved drafts and a URL that cannot skip steps. Built with Vite, React 19, strict TypeScript and Zod.

> Demo Wohnen GmbH is made up. Nothing you type is sent anywhere, and there are no real data in this repository.

**Status:** setup only (card APF-01). The form steps, progress ring, autosave and deploy come in the next cards. There is no live site yet.

## What is in it so far

- Shared themes: Clay, Nordic, Gloss, and Neon labelled optional, each in light and dark. There is no high-contrast theme. First-time visitors get Gloss in dark.
- A motion toggle next to the theme controls. Motion is static by default, and `prefers-reduced-motion` forces static and locks the toggle.
- German by default, with an EN/DE switch. UI text is in `src/i18n/de.json` and `src/i18n/en.json`, parsed with Zod. The German text uses the formal **Sie**; a test rejects du-forms.
- Choices are saved in the browser under `tenant-application.prefs` and `tenant-application.lang`. Unreadable values are backed up, never wiped.
- A leak guard (`npm run guard`) that fails on forbidden names and key-shaped values, run in CI.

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
