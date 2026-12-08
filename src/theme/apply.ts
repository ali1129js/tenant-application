import { DEFAULT_SCHEME, DEFAULT_THEME, PREFS_KEY } from "../lib/prefs";
import type { Motion, Scheme, Theme } from "../lib/prefs";

const REDUCE = "(prefers-reduced-motion: reduce)";

type Match = (query: string) => { matches: boolean };
const browserMatch: Match = (q) => window.matchMedia(q);

/** True when the operating system asks for reduced motion. */
export function prefersReducedMotion(match: Match = browserMatch): boolean {
  return match(REDUCE).matches;
}

/** Reduced motion always wins over the saved choice. */
export function effectiveMotion(stored: Motion, match: Match = browserMatch): Motion {
  return prefersReducedMotion(match) ? "static" : stored;
}

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = theme;
}

export function applyScheme(scheme: Scheme, root: HTMLElement = document.documentElement): void {
  root.dataset.scheme = scheme;
  root.style.colorScheme = scheme;
}

/** Motion is only on when the page says so: data-motion="animated" on the root element. */
export function applyMotion(
  stored: Motion,
  root: HTMLElement = document.documentElement,
  match: Match = browserMatch,
): void {
  root.dataset.motion = effectiveMotion(stored, match);
}

/**
 * Inline bootstrap for index.html, run before paint so the first frame is already Gloss dark
 * (or the visitor's saved choices). Keep in sync with loadTheme / loadScheme / loadMotion.
 */
export const THEME_BOOTSTRAP = `(function(){function pick(list,value,fallback){return list.indexOf(value)>=0?value:fallback;}var themes=["clay","nordic","gloss","neon"];var schemes=["light","dark"];var motions=["static","animated"];var p={};try{var raw=localStorage.getItem("${PREFS_KEY}");if(raw!=null){var j=JSON.parse(raw);if(j&&typeof j==="object")p=j;}}catch(e){}var theme=pick(themes,p.theme,"${DEFAULT_THEME}");var scheme=pick(schemes,p.scheme,"${DEFAULT_SCHEME}");var motion=pick(motions,p.motion,"static");try{if(matchMedia("(prefers-reduced-motion: reduce)").matches)motion="static";}catch(e){motion="static";}var root=document.documentElement;root.dataset.theme=theme;root.dataset.scheme=scheme;root.dataset.motion=motion;root.style.colorScheme=scheme;})();`;
