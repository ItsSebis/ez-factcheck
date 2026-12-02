import type { Opinion } from "@ez-factcheck/core";
import { useTranslation } from "react-i18next";

function List({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-3">
      <h4 className="text-sm font-semibold">{title}</h4>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
        {items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

export function Opinions({
  opinions,
  activeId,
  onJump,
}: {
  opinions: Opinion[];
  activeId: string | null;
  onJump: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="op-h" className="mt-8">
      <h2 id="op-h" className="text-lg font-semibold">
        {t("section.opinions")} ({opinions.length})
      </h2>
      <div className="mt-3 space-y-3">
        {opinions.map((o) => (
          <details
            key={o.id}
            id={`entry-${o.id}`}
            open={activeId === o.id ? true : undefined}
            className={`scroll-mt-4 rounded-xl border p-4 ${
              activeId === o.id
                ? "border-blue-500 ring-2 ring-blue-500"
                : "border-neutral-200 dark:border-neutral-700"
            }`}
          >
            <summary className="cursor-pointer font-medium">
              <span className="mr-2 rounded bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-900 dark:bg-blue-900/50 dark:text-blue-100">
                💬 {t(`opinionKind.${o.kind}`)}
              </span>
              {o.text}
            </summary>
            <button
              type="button"
              onClick={() => onJump(`hl-${o.id}`)}
              className="mt-2 text-sm text-blue-700 underline dark:text-blue-300"
            >
              {t("facts.showInText")}
            </button>
            <p className="mt-3 text-sm">
              <strong>{t("opinion.assumption")}:</strong> {o.underlyingAssumption}
            </p>
            <List title={t("opinion.weigh")} items={o.howToWeigh} />
            <List title={t("opinion.criticise")} items={o.howToCriticise} />
            <List title={t("opinion.questions")} items={o.questionsToAsk} />
          </details>
        ))}
      </div>
    </section>
  );
}
