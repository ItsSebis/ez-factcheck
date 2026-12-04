import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsForm } from "@ez-factcheck/ui";
import { useSettings } from "./lib/useSettings";
import { LegalPage } from "./pages/LegalPage";
import { AdminPage } from "./pages/AdminPage";
import { AboutPage } from "./pages/AboutPage";
import { CheckPage } from "./pages/CheckPage";
import { SamplesPage } from "./pages/SamplesPage";
import { SharedPage } from "./pages/SharedPage";

type Route = "check" | "settings" | "samples" | "about" | "shared" | "admin" | "legal";

const SHARE_ID = /^#\/r\/([A-Za-z0-9_-]{22})$/;

function routeFromHash(hash: string): Route {
  if (hash.startsWith("#/settings")) return "settings";
  if (hash.startsWith("#/samples")) return "samples";
  if (hash.startsWith("#/admin")) return "admin";
  if (hash.startsWith("#/legal")) return "legal";
  if (hash.startsWith("#/about") || hash.startsWith("#/limits")) return "about";
  if (SHARE_ID.test(hash)) return "shared";
  return "check";
}

export function App() {
  const { t, i18n } = useTranslation();
  const [hash, setHash] = useState(() => window.location.hash);
  const route = routeFromHash(hash);
  const { settings, update, forgetKeys } = useSettings();

  // Paper cannot click: open every collapsed section while printing, close the same ones afterwards.
  useEffect(() => {
    let opened: HTMLDetailsElement[] = [];
    const before = () => {
      opened = [...document.querySelectorAll("details:not([open])")] as HTMLDetailsElement[];
      for (const d of opened) d.open = true;
    };
    const after = () => {
      for (const d of opened) d.open = false;
      opened = [];
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);

  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const nav: [Route, string][] = [
    ["check", "#/"],
    ["settings", "#/settings"],
    ["samples", "#/samples"],
    ["about", "#/about"],
  ];

  return (
    <>
      <main className="mx-auto max-w-3xl px-4 py-6">
        <header className="flex items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold">{t("app.name")}</h1>
          <div className="flex gap-1" role="group" aria-label={t("ui.language")}>
            {(["de", "en"] as const).map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={i18n.language === l}
                onClick={() => void i18n.changeLanguage(l)}
                className="rounded border border-neutral-300 px-2 py-1 text-sm uppercase aria-pressed:bg-neutral-900 aria-pressed:text-white dark:border-neutral-600 dark:aria-pressed:bg-white dark:aria-pressed:text-neutral-900"
              >
                {l}
              </button>
            ))}
          </div>
        </header>
        <p className="mt-1 text-neutral-600 dark:text-neutral-300">{t("app.tagline")}</p>
        <nav
          aria-label={t("nav.label")}
          className="mt-3 flex gap-4 border-b border-neutral-300 pb-2 dark:border-neutral-700"
        >
          {nav.map(([r, href]) => (
            <a
              key={r}
              href={href}
              aria-current={route === r ? "page" : undefined}
              className="aria-[current=page]:font-semibold aria-[current=page]:underline"
            >
              {t(`nav.${r}`)}
            </a>
          ))}
        </nav>

        {route === "check" && <CheckPage settings={settings} />}
        {route === "settings" && (
          <SettingsForm
            settings={settings}
            onChange={update}
            onForget={forgetKeys}
            disclaimerHref="#/about"
          />
        )}
        {route === "samples" && <SamplesPage />}
        {route === "legal" && <LegalPage />}
        {route === "admin" && <AdminPage settings={settings} />}
        {route === "about" && <AboutPage focusLimits={hash.startsWith("#/limits")} />}
        {route === "shared" && <SharedPage id={SHARE_ID.exec(hash)?.[1] ?? ""} />}
      </main>
      <footer className="no-print mx-auto max-w-3xl border-t border-neutral-300 px-4 py-4 text-sm dark:border-neutral-700">
        <nav aria-label={t("footer.label")} className="flex gap-4">
          <a className="text-blue-800 underline dark:text-blue-300" href="#/legal">
            {t("nav.legal")}
          </a>
          <a className="text-blue-800 underline dark:text-blue-300" href="#/about">
            {t("nav.about")}
          </a>
        </nav>
      </footer>
    </>
  );
}
