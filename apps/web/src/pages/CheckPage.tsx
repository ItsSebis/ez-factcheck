import type { CheckEvent } from "@ez-factcheck/core";
import { useEffect, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ResultView } from "../components/ResultView";
import { streamCheck } from "../lib/api";
import { reduceRun, type RunState } from "../lib/progress";
import { hasLlmKey, type Settings } from "../lib/settings";

const MAX_CHARS = 8000;

/** `useReducer` accepts a null event to reset. */
function runReducer(state: RunState, ev: CheckEvent | null): RunState {
  return ev === null ? { status: "idle" } : reduceRun(state, ev);
}

export function CheckPage({ settings }: { settings: Settings }) {
  const { t, i18n } = useTranslation();
  const [text, setText] = useState("");
  const [run, dispatch] = useReducer(runReducer, { status: "idle" });
  const abort = useRef<AbortController | null>(null);
  const keyed = hasLlmKey(settings);

  useEffect(() => () => abort.current?.abort(), []);

  const start = () => {
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    dispatch(null);
    dispatch({ type: "stage", stage: "reading" });
    void streamCheck(text, settings, dispatch, ctl.signal);
  };
  const cancel = () => {
    abort.current?.abort();
    dispatch(null);
  };

  // Output language follows the checked text.
  useEffect(() => {
    if (run.status === "done") void i18n.changeLanguage(run.result.language);
  }, [run, i18n]);

  if (!keyed)
    return (
      <section
        aria-labelledby="nokey-h"
        className="mt-8 rounded-xl border border-dashed border-neutral-400 p-6 text-center"
      >
        <h2 id="nokey-h" className="text-lg font-semibold">
          {t("empty.title")}
        </h2>
        <p className="mx-auto mt-2 max-w-prose text-neutral-600 dark:text-neutral-300">
          {t("empty.body")}
        </p>
        <a
          href="#/settings"
          className="mt-4 inline-block rounded bg-blue-600 px-4 py-2 font-medium text-white"
        >
          {t("empty.cta")}
        </a>
      </section>
    );

  const running = run.status === "running";
  return (
    <>
      {settings.searchKey.trim() === "" && (
        <div
          role="note"
          className="mt-4 rounded-lg bg-yellow-50 p-3 text-sm text-yellow-900 dark:bg-yellow-900/30 dark:text-yellow-100"
        >
          {t("warn.noSearch")}{" "}
          <a className="underline" href="#/settings">
            {t("warn.fix")}
          </a>
        </div>
      )}
      <form
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!running && text.trim()) start();
        }}
      >
        <label htmlFor="input-text" className="block font-medium">
          {t("check.label")}
        </label>
        <textarea
          id="input-text"
          value={text}
          maxLength={MAX_CHARS}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          className="mt-1 w-full rounded border border-neutral-300 p-2 dark:border-neutral-600 dark:bg-neutral-900"
        />
        <div className="mt-1 flex items-center justify-between text-sm text-neutral-500">
          <span>{t("check.count", { count: text.length, max: MAX_CHARS })}</span>
          <span className="flex gap-2">
            {running && (
              <button type="button" onClick={cancel} className="rounded border px-3 py-1">
                {t("check.cancel")}
              </button>
            )}
            <button
              type="submit"
              disabled={running || !text.trim()}
              className="rounded bg-blue-600 px-4 py-1 font-medium text-white disabled:opacity-50"
            >
              {t("check.run")}
            </button>
          </span>
        </div>
      </form>

      <div aria-live="polite" className="mt-4">
        {run.status === "running" && (
          <p role="status">
            {t(`stage.${run.stage}`)}
            {run.total > 0 && ` (${run.done}/${run.total})`}
          </p>
        )}
        {run.status === "error" && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 p-3 text-red-900 dark:bg-red-900/30 dark:text-red-100"
          >
            {t(`error.${run.kind}`, { defaultValue: t("error.generic") })}
            <span className="mt-1 block text-sm opacity-80">{run.message}</span>
          </p>
        )}
      </div>

      {run.status === "done" && (
        <>
          {run.warnings > 0 && (
            <p role="note" className="mt-2 text-sm text-neutral-600 dark:text-neutral-300">
              {t("check.warnings", { count: run.warnings })}
            </p>
          )}
          <ResultView key={run.result.meta.createdAt} result={run.result} />
          <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-300">
            <CostLine run={run} />
          </p>
        </>
      )}
    </>
  );
}

function CostLine({ run }: { run: Extract<RunState, { status: "done" }> }) {
  const { t } = useTranslation();
  const c = run.result.meta.cost;
  const tokens = c ? c.inputTokens + c.outputTokens : 0;
  const usd =
    c?.estimatedUsd === undefined
      ? t("cost.unknownUsd")
      : t("cost.usd", { usd: c.estimatedUsd.toFixed(4) });
  return (
    <>{t("cost.line", { tokens: tokens.toLocaleString(), searches: run.stats.searches, usd })}</>
  );
}
