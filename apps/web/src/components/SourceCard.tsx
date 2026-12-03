import type { SourceInfo } from "@ez-factcheck/core";
import { useTranslation } from "react-i18next";

/** Where the checked text came from. Everything shown is text from a page or screenshot: rendered as plain text, never as HTML. */
export function SourceCard({ source }: { source: SourceInfo }) {
  const { t } = useTranslation();
  if (source.kind === "text") return null;
  const parts =
    source.kind === "url"
      ? [source.publisher, source.author, source.date?.slice(0, 10)]
      : [source.platform, source.author, source.handle, source.date, source.engagement];
  const line = parts.filter(Boolean).join(" · ");
  return (
    <aside
      aria-label={t("source.label")}
      className="mt-6 rounded-lg border border-neutral-300 p-3 text-sm dark:border-neutral-600"
    >
      <p className="font-medium">
        {source.kind === "url" ? t("source.page") : t("source.screenshot")}
        {source.title ? `: ${source.title}` : ""}
      </p>
      {line && <p className="mt-1 text-neutral-600 dark:text-neutral-300">{line}</p>}
      {source.context && (
        <p className="mt-1 text-neutral-600 dark:text-neutral-300">{source.context}</p>
      )}
      {source.url && (
        <p className="mt-1 break-all text-neutral-600 dark:text-neutral-300">{source.url}</p>
      )}
    </aside>
  );
}
