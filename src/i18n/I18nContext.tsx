import { useMemo } from "react";
import type { ReactNode } from "react";
import type { Lang } from "./lang";
import { createI18n } from "./strings";
import { I18nContext } from "./useI18n";

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value = useMemo(() => createI18n(lang), [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
