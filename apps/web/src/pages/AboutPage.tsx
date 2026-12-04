import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Disclaimer } from "@ez-factcheck/ui";

const VERDICTS = ["true", "false", "misleading", "unverifiable", "vague_guess"] as const;

function List({ prefix, n }: { prefix: string; n: number }) {
  const { t } = useTranslation();
  return (
    <ul className="mt-2 list-disc space-y-2 pl-5">
      {Array.from({ length: n }, (_, i) => (
        <li key={i}>{t(`${prefix}.${i + 1}`)}</li>
      ))}
    </ul>
  );
}

export function AboutPage({ focusLimits }: { focusLimits: boolean }) {
  const { t } = useTranslation();
  useEffect(() => {
    if (focusLimits) document.getElementById("limits")?.scrollIntoView();
  }, [focusLimits]);
  const server = typeof window === "undefined" ? "https://…" : window.location.origin;
  const h = "mt-6 text-lg font-semibold";
  return (
    <article className="mt-6 max-w-prose">
      <h2 className="text-xl font-semibold">{t("about.title")}</h2>
      <h3 className={h}>{t("about.what.h")}</h3>
      <p className="mt-2">{t("about.what.p")}</p>
      <h3 id="disclaimer" className={h}>
        {t("about.resp.h")}
      </h3>
      <Disclaimer variant="list" />
      <ul className="mt-2 list-disc space-y-2 pl-5">
        <li>{t("about.resp.4")}</li>
        <li>{t("about.resp.5")}</li>
      </ul>
      <h3 className={h}>{t("about.how.h")}</h3>
      <List prefix="about.how" n={5} />
      <h3 className={h}>{t("about.verdicts.h")}</h3>
      <ul className="mt-2 list-disc space-y-2 pl-5">
        {VERDICTS.map((v) => (
          <li key={v}>{t(`about.verdicts.${v}`)}</li>
        ))}
      </ul>
      <h3 id="limits" tabIndex={-1} className={h}>
        {t("about.limits.h")}
      </h3>
      <List prefix="about.limits" n={7} />
      <h3 className={h}>{t("about.privacy.h")}</h3>
      <List prefix="about.privacy" n={4} />
      <h3 id="extension" className={h}>
        {t("about.ext.h")}
      </h3>
      <p className="mt-2">{t("about.ext.p")}</p>
      <ol className="mt-2 list-decimal space-y-2 pl-5">
        {[1, 2, 3, 4].map((i) => (
          <li key={i}>{t(`about.ext.${i}`, { server })}</li>
        ))}
      </ol>
      <p className="mt-2">
        <a
          className="text-blue-800 underline dark:text-blue-300"
          href="https://github.com/ItsSebis/ez-factcheck/blob/main/apps/extension/README.md"
          target="_blank"
          rel="noreferrer noopener"
        >
          {t("about.ext.link")}
        </a>
      </p>
      <h3 className={h}>{t("about.open.h")}</h3>
      <p className="mt-2">{t("about.open.p")}</p>
    </article>
  );
}
