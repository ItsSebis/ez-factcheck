import { safeHref } from "../lib/safe-url";
import { VERDICTS, type Claim, type Verdict } from "@ez-factcheck/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { VerdictBadge } from "./VerdictBadge";

export function Facts({
  claims,
  activeId,
  onJump,
}: {
  claims: Claim[];
  activeId: string | null;
  onJump: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<Verdict | null>(null);
  const shown = filter ? claims.filter((c) => c.verdict === filter) : claims;
  return (
    <section aria-labelledby="facts-h" className="mt-8">
      <h2 id="facts-h" className="text-lg font-semibold">
        {t("section.facts")} ({claims.length})
      </h2>
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={t("facts.filter")}>
        {VERDICTS.map((v) => {
          const n = claims.filter((c) => c.verdict === v).length;
          if (n === 0) return null;
          const on = filter === v;
          return (
            <button
              key={v}
              type="button"
              aria-pressed={on}
              onClick={() => setFilter(on ? null : v)}
              className={`rounded-full border px-3 py-1 text-sm ${
                on
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-neutral-300 dark:border-neutral-600"
              }`}
            >
              {t(`verdict.${v}`)} ({n})
            </button>
          );
        })}
      </div>
      <ul className="mt-3 space-y-3">
        {shown.map((c) => (
          <li
            key={c.id}
            id={`entry-${c.id}`}
            className={`scroll-mt-4 rounded-xl border p-4 ${
              activeId === c.id
                ? "border-blue-500 ring-2 ring-blue-500"
                : "border-neutral-200 dark:border-neutral-700"
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <VerdictBadge verdict={c.verdict} />
              <span className="text-xs text-neutral-600 dark:text-neutral-400">
                {t(`confidence.${c.confidence}`)}
              </span>
              <button
                type="button"
                onClick={() => onJump(`hl-${c.id}`)}
                className="ml-auto text-sm text-blue-700 underline dark:text-blue-300"
              >
                {t("facts.showInText")}
              </button>
            </div>
            <p className="mt-2 font-medium">{c.text}</p>
            <p className="mt-1 text-sm">{c.explanation}</p>
            {c.sources.length > 0 && (
              <ul className="mt-3 space-y-2 text-sm">
                {c.sources.map((s) => (
                  <li key={s.url} className="rounded-lg bg-neutral-50 p-2 dark:bg-neutral-800/60">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-neutral-200 px-1.5 text-xs font-semibold dark:bg-neutral-700">
                        {t("source.tier", { tier: s.tier })}
                      </span>
                      <span className="text-xs text-neutral-600 dark:text-neutral-400">
                        {t(`stance.${s.stance}`)}
                      </span>
                      {safeHref(s.url) ? (
                        <a
                          href={safeHref(s.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-700 underline dark:text-blue-300"
                        >
                          {s.title}
                        </a>
                      ) : (
                        <span>{s.title}</span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                      {s.publisher}
                      {s.date ? `, ${s.date}` : ""}
                    </p>
                    <blockquote className="mt-1 border-l-2 border-neutral-300 pl-2 italic dark:border-neutral-600">
                      {s.passage}
                    </blockquote>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
