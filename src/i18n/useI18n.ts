import { createContext, useContext } from "react";
import { ENGLISH } from "./strings";
import type { I18n } from "./strings";

export const I18nContext = createContext<I18n>(ENGLISH);

/** Text helpers for the current language. Without a provider this is English. */
export function useI18n(): I18n {
  return useContext(I18nContext);
}
