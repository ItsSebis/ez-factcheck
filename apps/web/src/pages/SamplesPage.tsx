import { fixtures } from "@ez-factcheck/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ResultView } from "../components/ResultView";

/** The invented sample results from M1: a layout preview that needs no key. */
export function SamplesPage() {
  const { t, i18n } = useTranslation();
  const [index, setIndex] = useState(0);
  const current = fixtures[index];
  if (!current) throw new Error("No fixtures");

  useEffect(() => {
    void i18n.changeLanguage(fixtures[0]?.result.language ?? "en");
  }, [i18n]);

  const pick = (i: number) => {
    setIndex(i);
    const lang = fixtures[i]?.result.language;
    if (lang) void i18n.changeLanguage(lang);
  };

  return (
    <>
      <div
        role="note"
        className="mt-4 rounded-lg bg-yellow-50 p-3 text-sm text-yellow-900 dark:bg-yellow-900/30 dark:text-yellow-100"
      >
        {t("sample.banner")}
      </div>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={t("sample.pick")}>
        {fixtures.map((f, i) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={i === index}
            onClick={() => pick(i)}
            className="rounded-full border border-neutral-300 px-3 py-1 text-sm aria-pressed:border-blue-600 aria-pressed:bg-blue-600 aria-pressed:text-white dark:border-neutral-600"
          >
            {t(`sample.${f.id}`)}
          </button>
        ))}
      </div>
      <ResultView key={current.id} result={current.result} />
    </>
  );
}
