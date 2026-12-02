import { useTranslation } from "react-i18next";

export function App() {
  const { t } = useTranslation();
  return (
    <main className="mx-auto max-w-2xl p-6">
      <h1 className="text-2xl font-semibold">{t("app.name")}</h1>
      <p className="mt-2 text-neutral-600 dark:text-neutral-300">{t("app.tagline")}</p>
    </main>
  );
}
