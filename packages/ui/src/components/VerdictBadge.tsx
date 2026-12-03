import type { Verdict } from "@ez-factcheck/core";
import { useTranslation } from "react-i18next";
import { VERDICT_STYLE } from "../lib/verdict";

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const { t } = useTranslation();
  const s = VERDICT_STYLE[verdict];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-sm font-medium ${s.chip}`}
    >
      <span aria-hidden="true">{s.icon}</span>
      {t(`verdict.${verdict}`)}
    </span>
  );
}
