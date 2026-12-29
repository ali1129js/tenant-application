import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { ApplicationFlow } from "./components/ApplicationFlow";
import type { ApplicationDraft } from "./form/application";
import { I18nProvider } from "./i18n/I18nContext";
import { applyLang, loadLang, saveLang } from "./i18n/lang";
import type { Lang } from "./i18n/lang";
import { createI18n } from "./i18n/strings";
import { LandlordApp } from "./landlord/LandlordApp";
import { loadDraft, type LoadedDraft } from "./lib/draft-storage";
import { loadMotion, loadScheme, loadTheme, saveMotion, saveScheme, saveTheme } from "./lib/prefs";
import type { Motion, Scheme, Theme } from "./lib/prefs";
import { applyMotion, applyScheme, applyTheme, prefersReducedMotion } from "./theme/apply";
import { LangSwitch } from "./theme/LangSwitch";
import { MotionToggle } from "./theme/MotionToggle";
import { SchemeSwitch } from "./theme/SchemeSwitch";
import { ThemePicker } from "./theme/ThemePicker";

function isLandlordUrl(): boolean {
  return new URLSearchParams(window.location.search).get("view") === "landlord";
}

/** Mounted later when the page opened directly in the landlord area: read the saved draft then. */
function RestoredApplication() {
  const [loaded] = useState(() => loadDraft());
  return <ApplicationFlow initialDraft={loaded.draft} keptOldDraft={loaded.status === "kept"} />;
}

export function App({ initialDraft }: { initialDraft?: ApplicationDraft }) {
  // A draft passed in (tests, demos) wins. Otherwise load the saved one, once.
  const [loaded] = useState<LoadedDraft>(() =>
    initialDraft ? { status: "empty", draft: initialDraft } : loadDraft(),
  );
  const [theme, setTheme] = useState<Theme>(() => loadTheme());
  const [scheme, setScheme] = useState<Scheme>(() => loadScheme());
  const [motion, setMotion] = useState<Motion>(() => loadMotion());
  const [lang, setLang] = useState<Lang>(() => loadLang());
  const locked = prefersReducedMotion();
  const i18n = useMemo(() => createI18n(lang), [lang]);
  const [landlord, setLandlord] = useState(isLandlordUrl);
  const [openedAsLandlord] = useState(isLandlordUrl);
  const [tenantShown, setTenantShown] = useState(() => !isLandlordUrl());
  const [tenantSearch, setTenantSearch] = useState("");
  const shownLandlord = useRef(landlord);

  useEffect(() => {
    const onPopState = () => {
      const next = isLandlordUrl();
      if (!next) setTenantShown(true);
      setLandlord(next);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (shownLandlord.current === landlord) return;
    shownLandlord.current = landlord;
    document.getElementById("main")?.focus();
  }, [landlord]);

  function navigate(event: MouseEvent<HTMLAnchorElement>, toLandlord: boolean) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    if (toLandlord) {
      setTenantSearch(window.location.search);
      window.history.pushState(null, "", window.location.pathname + "?view=landlord");
    } else {
      window.history.pushState(null, "", window.location.pathname + (tenantSearch || ""));
      setTenantShown(true);
    }
    setLandlord(toLandlord);
  }

  useEffect(() => applyTheme(theme), [theme]);
  useEffect(() => applyScheme(scheme), [scheme]);
  useEffect(() => applyMotion(motion), [motion]);
  useEffect(() => {
    applyLang(lang);
    document.title = i18n.t("app.title");
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute("content", i18n.t("app.metaDescription"));
  }, [lang, i18n]);

  return (
    <I18nProvider lang={lang}>
      <div className="shell">
        <a className="skip-link" href="#main">
          {i18n.t("app.skip")}
        </a>
        <div className="app">
          <header className="app-header">
            <div>
              <p className="wordmark">{i18n.t("app.title")}</p>
              <p className="tagline">{i18n.t("app.tagline")}</p>
            </div>
            <div className="controls">
              <ThemePicker
                value={theme}
                onChange={(next) => {
                  setTheme(next);
                  saveTheme(next);
                }}
              />
              <SchemeSwitch
                value={scheme}
                onChange={(next) => {
                  setScheme(next);
                  saveScheme(next);
                }}
              />
              <MotionToggle
                value={motion}
                locked={locked}
                onChange={(next) => {
                  setMotion(next);
                  saveMotion(next);
                }}
              />
              <LangSwitch
                value={lang}
                onChange={(next) => {
                  setLang(next);
                  saveLang(next);
                }}
              />
            </div>
          </header>
          <p className="demo-notice" role="note">
            {i18n.t("app.demoNotice")}
          </p>
          <nav className="app-nav" aria-label={i18n.t("nav.label")}>
            {landlord ? (
              <a href={window.location.pathname + tenantSearch} onClick={(e) => navigate(e, false)}>
                {i18n.t("nav.tenant")}
              </a>
            ) : (
              <a
                href={window.location.pathname + "?view=landlord"}
                onClick={(e) => navigate(e, true)}
              >
                {i18n.t("nav.landlord")}
              </a>
            )}
          </nav>
          <main id="main" tabIndex={-1} className="stack">
            {/* Keep the tenant form mounted while hidden, so switching views loses nothing. */}
            {tenantShown ? (
              <div className="stack" hidden={landlord}>
                <section className="intro" aria-labelledby="home-title">
                  <h1 id="home-title">{i18n.t("home.title")}</h1>
                  <p>{i18n.t("home.intro")}</p>
                </section>
                {openedAsLandlord ? (
                  <RestoredApplication />
                ) : (
                  <ApplicationFlow
                    initialDraft={loaded.draft}
                    keptOldDraft={loaded.status === "kept"}
                  />
                )}
              </div>
            ) : null}
            {landlord ? <LandlordApp /> : null}
          </main>
        </div>
        <footer className="site-footer">
          <p>{i18n.t("app.footer")}</p>
        </footer>
      </div>
    </I18nProvider>
  );
}
