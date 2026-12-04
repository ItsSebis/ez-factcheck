import type { Result } from "@ez-factcheck/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Disclaimer } from "./Disclaimer";
import { Facts } from "./Facts";
import { Grades } from "./Grades";
import { HighlightedText } from "./HighlightedText";
import { Opinions } from "./Opinions";

export function ResultView({
  result,
  limitsHref = "#/limits",
}: {
  result: Result;
  /** Where "how this works and what it cannot do" leads. The extension points it at the server's page. */
  limitsHref?: string;
}) {
  const { t } = useTranslation();
  const [activeId, setActiveId] = useState<string | null>(null);

  const scrollTo = (domId: string) => {
    const el = document.getElementById(domId);
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    el.focus({ preventScroll: true });
  };
  /** Click on a highlight: scroll to its entry. */
  const select = (id: string) => {
    setActiveId(id);
    scrollTo(`entry-${id}`);
  };
  /** Click on "show in text" in an entry: scroll back to the highlight. */
  const jumpBack = (domId: string) => {
    setActiveId(domId.replace(/^hl-/, ""));
    scrollTo(domId);
  };

  return (
    <article>
      <Disclaimer variant="box" />
      <p className="mt-6 text-lg">{result.summary}</p>
      <Grades grades={result.grades} />
      <HighlightedText result={result} activeId={activeId} onSelect={select} />
      <Facts claims={result.claims} activeId={activeId} onJump={jumpBack} />
      <Opinions opinions={result.opinions} activeId={activeId} onJump={jumpBack} />
      <section
        aria-labelledby="lim-h"
        className="mt-8 rounded-xl bg-neutral-100 p-4 dark:bg-neutral-800"
      >
        <h2 id="lim-h" className="font-semibold">
          {t("section.limitations")}
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          {result.limitations.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-neutral-600 dark:text-neutral-300">
          {t("limits.notOracle")} {t("disclaimer.short")}
        </p>
        <p className="no-print mt-1 text-sm">
          <a
            className="text-blue-800 underline dark:text-blue-300"
            href={limitsHref}
            {...(limitsHref.startsWith("http")
              ? { target: "_blank", rel: "noreferrer noopener" }
              : {})}
          >
            {t("limits.link")}
          </a>
        </p>
      </section>
    </article>
  );
}
