import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import de from "../locales/de.json";
import en from "../locales/en.json";

export const SUPPORTED_LANGUAGES = ["de", "en"] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

/** Default by browser language; anything that is not German falls back to English. */
export function detectLanguage(navigatorLanguages: readonly string[]): Language {
  for (const tag of navigatorLanguages) {
    const base = tag.toLowerCase().split("-")[0];
    if (base === "de") return "de";
    if (base === "en") return "en";
  }
  return "en";
}

const languages = typeof navigator === "undefined" ? [] : navigator.languages;

void i18n.use(initReactI18next).init({
  // Copies: apps add their own keys with addResourceBundle, which merges into the object it is given.
  resources: { de: { translation: { ...de } }, en: { translation: { ...en } } },
  lng: detectLanguage(languages),
  fallbackLng: "en",
  keySeparator: false,
  interpolation: { escapeValue: false },
});

export default i18n;
