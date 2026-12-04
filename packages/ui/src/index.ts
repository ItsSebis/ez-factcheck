// Shared by the web app and the browser extension: the result view, the settings form, the check
// API client, and the pure helpers behind them. Source-only package, like core.
export { Disclaimer } from "./components/Disclaimer";
export { ResultView } from "./components/ResultView";
export { SourceCard } from "./components/SourceCard";
export { SettingsForm } from "./components/SettingsForm";
export { VerdictBadge } from "./components/VerdictBadge";
export * from "./lib/api";
export * from "./lib/settings";
export * from "./lib/progress";
export * from "./lib/image";
export * from "./lib/export";
export * from "./lib/debug";
export * from "./lib/card";
export { safeHref } from "./lib/safe-url";
export { VERDICT_STYLE } from "./lib/verdict";
export { default as i18n, detectLanguage, SUPPORTED_LANGUAGES, type Language } from "./i18n/index";
