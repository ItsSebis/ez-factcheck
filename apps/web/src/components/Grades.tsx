import { gradeLetter, type Grade, type Result } from "@ez-factcheck/core";
import { useTranslation } from "react-i18next";

function GradeCard({
  title,
  grade,
  letter,
  note,
}: {
  title: string;
  grade: Grade;
  letter: boolean;
  note?: string;
}) {
  const { t } = useTranslation();
  const l = letter ? gradeLetter(grade.score) : null;
  return (
    <div className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-700">
      <h3 className="text-sm font-semibold text-neutral-600 dark:text-neutral-300">{title}</h3>
      <p className="mt-1 flex items-baseline gap-2">
        {grade.score === null ? (
          <span className="text-xl font-semibold">{t("grade.none")}</span>
        ) : (
          <>
            <span className="text-3xl font-bold">{grade.score}</span>
            <span className="text-neutral-600 dark:text-neutral-400">{letter ? "/ 100" : "%"}</span>
            {l && (
              <span className="ml-auto rounded bg-neutral-100 px-2 py-0.5 text-lg font-bold dark:bg-neutral-800">
                {l}
              </span>
            )}
          </>
        )}
      </p>
      {grade.basedOn !== undefined && (
        <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
          {t("grade.basedOn", { count: grade.basedOn })}
        </p>
      )}
      {note && <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">{note}</p>}
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-blue-700 dark:text-blue-300">
          {t("grade.why")}
        </summary>
        <p className="mt-1">{grade.why}</p>
      </details>
    </div>
  );
}

export function Grades({ grades }: { grades: Result["grades"] }) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="grades-h" className="mt-6">
      <h2 id="grades-h" className="sr-only">
        {t("section.grades")}
      </h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <GradeCard title={t("grade.factfulness")} grade={grades.factfulness} letter />
        <GradeCard title={t("grade.neutrality")} grade={grades.neutrality} letter />
        <GradeCard
          title={t("grade.opinionShare")}
          grade={grades.opinionShare}
          letter={false}
          note={t("grade.opinionShareNote")}
        />
      </div>
    </section>
  );
}
