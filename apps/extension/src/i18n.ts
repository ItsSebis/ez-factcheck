import { i18n } from "@ez-factcheck/ui";
import de from "./locales/de.json";
import en from "./locales/en.json";

// The shared keys come with the ui package; these are the extension's own.
i18n.addResourceBundle("de", "translation", de, true, true);
i18n.addResourceBundle("en", "translation", en, true, true);

export default i18n;
