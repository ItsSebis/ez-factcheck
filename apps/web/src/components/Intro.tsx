import { useTranslation } from "react-i18next";
import { Disclaimer } from "@ez-factcheck/ui";

/** Landing text on the check page: what the tool does in three steps, and where to read the limits. */
export function Intro() {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="intro-h" className="mt-6">
      <h2 id="intro-h" className="text-lg font-semibold">
        {t("intro.title")}
      </h2>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>{t("intro.step1")}</li>
        <li>{t("intro.step2")}</li>
        <li>{t("intro.step3")}</li>
      </ol>
      <div className="mt-3">
        <Disclaimer variant="compact" href="#/about" />
      </div>
      <p className="mt-2">
        <a className="text-blue-800 underline dark:text-blue-300" href="#/about">
          {t("intro.more")}
        </a>
      </p>
    </section>
  );
}
