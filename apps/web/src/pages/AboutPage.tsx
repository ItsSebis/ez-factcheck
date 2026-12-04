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
      <h3 className={h}>{t("about.open.h")}</h3>
      <p className="mt-2">{t("about.open.p")}</p>
    </article>
  );
}
