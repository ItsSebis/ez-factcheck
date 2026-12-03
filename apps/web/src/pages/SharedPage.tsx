import type { Result } from "@ez-factcheck/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ResultActions } from "../components/ResultActions";
import { ResultView } from "../components/ResultView";
import { SourceCard } from "../components/SourceCard";
import { loadShare } from "../lib/api";

type State =
  | { status: "loading" }
  | { status: "gone" }
  | { status: "error" }
  | { status: "ok"; result: Result; expiresAt: string };

export function SharedPage({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let live = true;
    setState({ status: "loading" });
    void loadShare(id).then((r) => {
      if (!live) return;
      if (r.ok) {
        setState({ status: "ok", result: r.result, expiresAt: r.expiresAt });
        void i18n.changeLanguage(r.result.language);
      } else setState({ status: r.failure.kind === "not_found" ? "gone" : "error" });
    });
    return () => {
      live = false;
    };
  }, [id, i18n]);

  if (state.status === "loading")
    return (
      <p role="status" className="mt-6">
        {t("shared.loading")}
      </p>
    );
  if (state.status !== "ok")
    return (
      <section className="mt-6 rounded-lg bg-yellow-50 p-4 text-yellow-900 dark:bg-yellow-900/30 dark:text-yellow-100">
        <h2 className="font-semibold">
          {t(state.status === "gone" ? "shared.goneTitle" : "shared.errorTitle")}
        </h2>
        <p className="mt-1">{t(state.status === "gone" ? "shared.gone" : "shared.error")}</p>
        <a href="#/" className="mt-2 inline-block underline">
          {t("shared.home")}
        </a>
      </section>
    );
  return (
    <>
      <p
        role="note"
        className="mt-4 rounded-lg bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-900/30 dark:text-blue-100"
      >
        {t("shared.banner", {
          date: new Date(state.expiresAt).toLocaleDateString(i18n.language),
          created: new Date(state.result.meta.createdAt).toLocaleDateString(i18n.language),
        })}
      </p>
      {state.result.meta.source && <SourceCard source={state.result.meta.source} />}
      <ResultView result={state.result} />
      <ResultActions result={state.result} canShare={false} />
    </>
  );
}
