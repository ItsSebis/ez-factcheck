import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSettings } from "./lib/useSettings";
import { CheckPage } from "./pages/CheckPage";
import { SamplesPage } from "./pages/SamplesPage";
import { SettingsPage } from "./pages/SettingsPage";

type Route = "check" | "settings" | "samples";

function routeFromHash(hash: string): Route {
  if (hash.startsWith("#/settings")) return "settings";
  if (hash.startsWith("#/samples")) return "samples";
  return "check";
}

export function App() {
  const { t, i18n } = useTranslation();
  const [route, setRoute] = useState<Route>(() => routeFromHash(window.location.hash));
  const { settings, update, forgetKeys } = useSettings();

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const nav: [Route, string][] = [
    ["check", "#/"],
    ["settings", "#/settings"],
    ["samples", "#/samples"],
  ];

  return (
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
        <SettingsPage settings={settings} onChange={update} onForget={forgetKeys} />
      )}
      {route === "samples" && <SamplesPage />}
    </main>
  );
}
