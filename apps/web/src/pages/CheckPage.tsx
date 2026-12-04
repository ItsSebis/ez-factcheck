import type { CheckEvent } from "@ez-factcheck/core";
import { useEffect, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ResultView,
  SourceCard,
  hasLlmKey,
  hasSearch,
  prepareImage,
  reduceRun,
  streamCheck,
  type CheckInput,
  type ImageProblemCode,
  type PreparedImage,
  type RunState,
  type Settings,
} from "@ez-factcheck/ui";
import { PROVIDER_PRESETS } from "@ez-factcheck/core";
import { Intro } from "../components/Intro";
import { ResultActions } from "../components/ResultActions";
import { fetchServerConfig } from "../lib/web-api";

type Mode = "text" | "url" | "image";

const MAX_CHARS = 8000;

/** `useReducer` accepts a null event to reset. */
function runReducer(state: RunState, ev: CheckEvent | null): RunState {
  return ev === null ? { status: "idle" } : reduceRun(state, ev);
}

export function CheckPage({ settings }: { settings: Settings }) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<Mode>("text");
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [image, setImage] = useState<PreparedImage | null>(null);
  const [imageProblem, setImageProblem] = useState<ImageProblemCode | null>(null);
  const [run, dispatch] = useReducer(runReducer, { status: "idle" });
  const abort = useRef<AbortController | null>(null);
  // Link input needs a server that can fetch pages safely; Cloudflare Workers cannot.
  const [urlInput, setUrlInput] = useState(true);
  useEffect(() => {
    void fetchServerConfig().then((c) => setUrlInput(c.urlInput));
  }, []);
  const keyed = hasLlmKey(settings);
  const vision = PROVIDER_PRESETS[settings.provider].connection.supportsVision ?? false;

  useEffect(() => () => abort.current?.abort(), []);

  const input: CheckInput | null =
    mode === "text"
      ? text.trim()
        ? { text }
        : null
      : mode === "url"
        ? url.trim()
          ? { url: url.trim() }
          : null
        : image
          ? { image: { dataBase64: image.dataBase64, mimeType: image.mimeType } }
          : null;

  const start = () => {
    if (!input) return;
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    dispatch(null);
    dispatch({
      type: "stage",
      stage: mode === "url" ? "fetching" : mode === "image" ? "transcribing" : "reading",
    });
    void streamCheck(input, settings, dispatch, ctl.signal);
  };
  const cancel = () => {
    abort.current?.abort();
    dispatch(null);
  };

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    setImageProblem(null);
    const res = await prepareImage(file);
    if (res.ok) setImage(res.image);
    else setImageProblem(res.problem);
  };

  // Paste a screenshot from the clipboard (Ctrl+V) while the screenshot tab is open.
  useEffect(() => {
    if (mode !== "image") return;
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) =>
        f.type.startsWith("image/"),
      );
      if (file) {
        e.preventDefault();
        void loadFile(file);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [mode]);

  // Output language follows the checked text.
  useEffect(() => {
    if (run.status === "done") void i18n.changeLanguage(run.result.language);
  }, [run, i18n]);

  if (!keyed)
    return (
      <>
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
        <Intro />
      </>
    );

  const running = run.status === "running";
  return (
    <>
      {!hasSearch(settings) && (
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
      <div role="tablist" aria-label={t("check.mode")} className="mt-4 flex gap-1">
        {(["text", "url", "image"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            id={`tab-${m}`}
            aria-selected={mode === m}
            aria-controls="input-panel"
            disabled={(m === "image" && !vision) || (m === "url" && !urlInput)}
            onClick={() => setMode(m)}
            className="rounded-t border border-b-0 border-neutral-300 px-4 py-2 aria-selected:bg-blue-600 aria-selected:text-white disabled:opacity-50 dark:border-neutral-600"
          >
            {t(`check.mode.${m}`)}
          </button>
        ))}
      </div>
      {!vision && <p className="mt-1 text-sm text-neutral-600">{t("warn.no_vision")}</p>}
      {!urlInput && <p className="mt-1 text-sm text-neutral-600">{t("warn.no_url")}</p>}
      <div
        id="input-panel"
        role="tabpanel"
        aria-labelledby={`tab-${mode}`}
        className="rounded-b border border-neutral-300 p-3 dark:border-neutral-600"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!running && input) start();
          }}
        >
          {mode === "text" && (
            <>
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
              <div className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                {t("check.count", { count: text.length, max: MAX_CHARS })}
              </div>
            </>
          )}
          {mode === "url" && (
            <>
              <label htmlFor="input-url" className="block font-medium">
                {t("check.urlLabel")}
              </label>
              <input
                id="input-url"
                type="url"
                inputMode="url"
                placeholder="https://"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="mt-1 w-full rounded border border-neutral-300 p-2 dark:border-neutral-600 dark:bg-neutral-900"
              />
              <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
                {t("check.urlHelp")}
              </p>
            </>
          )}
          {mode === "image" && (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void loadFile(e.dataTransfer.files[0]);
              }}
              className="rounded border border-dashed border-neutral-400 p-4 text-center"
            >
              {image ? (
                <>
                  <img
                    src={image.previewUrl}
                    alt={t("check.imageAlt")}
                    className="mx-auto max-h-64 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => setImage(null)}
                    className="mt-2 rounded border px-3 py-1 text-sm"
                  >
                    {t("check.imageRemove")}
                  </button>
                </>
              ) : (
                <>
                  <p>{t("check.imageHint")}</p>
                  <label className="mt-2 inline-block cursor-pointer rounded border px-3 py-1">
                    {t("check.imagePick")}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="sr-only"
                      onChange={(e) => void loadFile(e.target.files?.[0])}
                    />
                  </label>
                </>
              )}
              {imageProblem && (
                <p role="alert" className="mt-2 text-red-800 dark:text-red-200">
                  {t(`image.${imageProblem}`)}
                </p>
              )}
              <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-300">
                {t("check.imagePrivacy")}
              </p>
            </div>
          )}
          <div className="mt-2 flex justify-end gap-2">
            {running && (
              <button type="button" onClick={cancel} className="rounded border px-3 py-1">
                {t("check.cancel")}
              </button>
            )}
            <button
              type="submit"
              disabled={running || !input}
              className="rounded bg-blue-600 px-4 py-1 font-medium text-white disabled:opacity-50"
            >
              {t("check.run")}
            </button>
          </div>
        </form>
      </div>

      {run.status === "idle" && <Intro />}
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
            {run.kind === "ingest_failed"
              ? t(`ingest.${run.problem ?? "unknown"}`, { defaultValue: t("ingest.unknown") })
              : t(`error.${run.kind}`, { defaultValue: t("error.generic") })}
            {run.kind === "ingest_failed" && mode === "url" && (
              <button
                type="button"
                onClick={() => setMode("text")}
                className="mt-2 block rounded border border-current px-3 py-1 text-sm"
              >
                {t("ingest.pasteInstead")}
              </button>
            )}
            {run.kind !== "ingest_failed" && (
              <span className="mt-1 block text-sm opacity-80">{run.message}</span>
            )}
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
          {run.result.meta.source && <SourceCard source={run.result.meta.source} />}
          <ResultView key={run.result.meta.createdAt} result={run.result} />
          <ResultActions result={run.result} debug={{ log: run.log, stats: run.stats }} />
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
