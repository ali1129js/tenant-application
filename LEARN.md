# What this project teaches

_Stub from the setup card (APF-01). It grows with each card._

## Setup lessons

- **Start with the shared parts.** Themes, language files and the leak guard come first, so nothing has to be bolted on later.
- **Static by default.** Motion is off until the visitor turns it on, and the system's reduced-motion setting always wins.
- **Text lives in files.** Every sentence is a key in `de.json` and `en.json`, so tests can check that both languages stay in step.
- **A style rule can be a test.** German uses the formal Sie, so a test fails if a du-form slips in.
- **Saved data is never wiped.** Unreadable values are copied to a backup key before anything is replaced.

## Practice

Change `DEFAULT_THEME` in `src/lib/prefs.ts`, then find which tests fail and why. Put it back afterwards.
