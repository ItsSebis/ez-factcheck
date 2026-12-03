import { detectLanguage, i18n } from "@ez-factcheck/ui";
import de from "../locales/de.json";
import en from "../locales/en.json";

// The shared keys (result view, settings form, errors) come with the ui package; these are the
// web app's own: navigation, the check page, share links, admin, legal.
i18n.addResourceBundle("de", "translation", de, true, true);
i18n.addResourceBundle("en", "translation", en, true, true);

export { detectLanguage };
export default i18n;
