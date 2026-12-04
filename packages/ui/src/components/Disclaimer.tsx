import { useTranslation } from "react-i18next";

const POINTS = ["providers", "liability", "oracle"] as const;

/**
 * The disclaimer, in three variants so it appears wherever a verdict or a promise of one does:
 * - "box": a visible block with a heading (above the result),
 * - "list": just the three points, for pages that bring their own heading (About, Imprint),
 * - "compact": one short line (before any result exists: landing, settings, extension panel).
 * The three points are: results come from the user's own third-party providers (BYOK), the operator
 * is not liable for them or for third-party sources, and this is not a truth oracle.
 */
export function Disclaimer({
  variant,
  href,
}: {
  variant: "box" | "list" | "compact";
  /** Where "full disclaimer" leads (compact only). Omitted: no link. */
  href?: string | undefined;
}) {
  const { t } = useTranslation();
  if (variant === "compact")
    return (
      <p role="note" className="text-sm text-neutral-700 dark:text-neutral-300">
        {t("disclaimer.short")}
        {href && (
          <>
            {" "}
            <a
              className="text-blue-800 underline dark:text-blue-300"
              href={href}
              {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer noopener" } : {})}
            >
              {t("disclaimer.link")}
            </a>
          </>
        )}
      </p>
    );
  const list = (
    <ul className="mt-2 list-disc space-y-2 pl-5">
      {POINTS.map((p) => (
        <li key={p}>{t(`disclaimer.${p}`)}</li>
      ))}
    </ul>
  );
  if (variant === "list") return list;
  return (
    <section
      aria-labelledby="disc-h"
      className="mt-6 rounded-xl border border-amber-500 bg-amber-50 p-4 text-sm text-neutral-900 dark:border-amber-400 dark:bg-amber-950/40 dark:text-neutral-100"
    >
      <h2 id="disc-h" className="font-semibold">
        {t("disclaimer.title")}
      </h2>
      {list}
    </section>
  );
}
