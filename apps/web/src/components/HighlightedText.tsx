import type { Result } from "@ez-factcheck/core";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { buildSegments, toItems } from "../lib/segments";
import { VERDICT_STYLE } from "../lib/verdict";

export function HighlightedText({
  result,
  activeId,
  onSelect,
}: {
  result: Result;
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation();
  const segments = useMemo(
    () => buildSegments(result.text, toItems(result.claims, result.opinions)),
    [result],
  );
  return (
    <section aria-labelledby="text-h" className="mt-8">
      <h2 id="text-h" className="text-lg font-semibold">
        {t("section.text")}
      </h2>
      <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">{t("text.hint")}</p>
      <p className="mt-3 rounded-xl border border-neutral-200 p-4 leading-8 dark:border-neutral-700">
        {segments.map((seg, i) => {
          const { item } = seg;
          if (!item) return <span key={i}>{seg.text}</span>;
          const isClaim = item.kind === "claim";
          const label = isClaim ? t(`verdict.${item.claim.verdict}`) : t("opinion.label");
          const icon = isClaim ? VERDICT_STYLE[item.claim.verdict].icon : "💬";
          const style = isClaim
            ? VERDICT_STYLE[item.claim.verdict].mark
            : "underline decoration-blue-500 decoration-2 underline-offset-4";
          return (
            <button
              key={i}
              id={`hl-${item.id}`}
              type="button"
              onClick={() => onSelect(item.id)}
              aria-label={`${label}: ${seg.text}`}
              className={`mx-0.5 rounded px-1 text-left align-baseline [box-decoration-break:clone] ${style} ${
                activeId === item.id ? "ring-2 ring-blue-500" : ""
              }`}
            >
              <span aria-hidden="true" className="mr-1 text-xs font-bold">
                {icon}
              </span>
              {seg.text}
            </button>
          );
        })}
      </p>
    </section>
  );
}
