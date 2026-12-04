import type { CheckEvent } from "@ez-factcheck/core";
import {
  Disclaimer,
  ResultView,
  SettingsForm,
  SourceCard,
  hasLlmKey,
  loadSettings,
  reduceRun,
  saveSettings,
  streamCheck,
  type CheckInput,
  type RunState,
  type Settings,
  type Stores,
} from "@ez-factcheck/ui";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createChromeStores } from "../chrome-stores";
import { JOB_KEY, MAX_TEXT_CHARS, parseJob } from "../jobs";
import { normalizeServerUrl } from "../server-url";
import { readPage, readScreenshot, readSelection, type ReadProblem } from "./tabs";

const SERVER_KEY = "ezfc.server";
/** A job older than this was left over from an earlier session. */
const JOB_MAX_AGE_MS = 60_000;

function runReducer(state: RunState, ev: CheckEvent | null): RunState {
  return ev === null ? { status: "idle" } : reduceRun(state, ev);
}

type Env = { stores: Stores; settings: Settings; server: string };
type View = "check" | "settings";

export function App() {
  const { t, i18n } = useTranslation();
  const [env, setEnv] = useState<Env | null>(null);
  const [view, setView] = useState<View>("check");

  useEffect(() => {
    void createChromeStores(chrome.storage.local).then(({ stores, get }) => {
      const loaded = loadSettings(stores);
      setEnv({ stores, settings: { ...loaded, remember: true }, server: get(SERVER_KEY) ?? "" });
    });
  }, []);

  if (!env)
    return (
      <p role="status" className="p-4">
        {t("ext.working")}
      </p>
    );

  const configured = env.server !== "" && hasLlmKey(env.settings);
  const lang = i18n.language;
  return (
    <main className="p-3">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">{t("app.name")}</h1>
        <div className="flex gap-1" role="group" aria-label={t("ui.language")}>
          {(["de", "en"] as const).map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={lang === l}
              onClick={() => void i18n.changeLanguage(l)}
              className="rounded border border-neutral-300 px-2 py-0.5 text-xs uppercase aria-pressed:bg-neutral-900 aria-pressed:text-white dark:border-neutral-600 dark:aria-pressed:bg-white dark:aria-pressed:text-neutral-900"
            >
              {l}
            </button>
          ))}
        </div>
      </header>
      <nav
        aria-label={t("ext.nav")}
        className="mt-2 flex gap-4 border-b border-neutral-300 pb-1 dark:border-neutral-700"
      >
        {(["check", "settings"] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-current={view === v ? "page" : undefined}
            onClick={() => setView(v)}
            className="aria-[current=page]:font-semibold aria-[current=page]:underline"
          >
            {t(`ext.tab.${v}`)}
          </button>
        ))}
      </nav>
      {/* Both stay mounted: a running check must survive a look at the settings. */}
      <div hidden={view !== "check"}>
        <CheckView env={env} configured={configured} onSetup={() => setView("settings")} />
      </div>
      {view === "settings" && (
        <SettingsView
          env={env}
          onSettings={(settings) => {
            saveSettings(env.stores, { ...settings, remember: true });
            setEnv({ ...env, settings: { ...settings, remember: true } });
          }}
          onForget={() => {
            const next = { ...env.settings, llmKey: "", searchKey: "" };
            saveSettings(env.stores, next);
            setEnv({ ...env, settings: next });
          }}
          onServer={(server) => {
            env.stores.local.setItem(SERVER_KEY, server);
            setEnv({ ...env, server });
          }}
        />
      )}
    </main>
  );
}

function SettingsView({
  env,
  onSettings,
  onForget,
  onServer,
}: {
  env: Env;
  onSettings: (s: Settings) => void;
  onForget: () => void;
  onServer: (origin: string) => void;
}) {
  const { t } = useTranslation();
  const [address, setAddress] = useState(env.server);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const save = async () => {
    const parsed = normalizeServerUrl(address);
    if (!parsed.ok)
      return setNote({ kind: "error", text: t(`ext.server.invalid.${parsed.reason}`) });
    // Ask only if the extension does not have this address yet. Must run inside this click.
    const has = await chrome.permissions.contains({ origins: [parsed.pattern] });
    const granted = has || (await chrome.permissions.request({ origins: [parsed.pattern] }));
    if (!granted) return setNote({ kind: "error", text: t("ext.server.denied") });
    setAddress(parsed.origin);
    onServer(parsed.origin);
    setNote({ kind: "ok", text: t("ext.server.saved", { origin: parsed.origin }) });
  };

  return (
    <section className="mt-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label htmlFor="server" className="block font-medium">
          {t("ext.server.label")}
        </label>
        <input
          id="server"
          type="text"
          inputMode="url"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="https://"
          spellCheck={false}
          className="mt-1 w-full rounded border border-neutral-300 p-2 dark:border-neutral-600 dark:bg-neutral-900"
        />
        <p className="mt-1 text-sm text-neutral-700 dark:text-neutral-300">
          {t("ext.server.help")}
        </p>
        <button
          type="submit"
          className="mt-2 rounded bg-blue-700 px-3 py-1 text-sm font-medium text-white"
        >
          {t("ext.server.save")}
        </button>
        {note && (
          <p
            role={note.kind === "error" ? "alert" : "status"}
            className={`mt-2 text-sm ${note.kind === "error" ? "text-red-800 dark:text-red-200" : "text-green-800 dark:text-green-200"}`}
          >
            {note.text}
          </p>
        )}
      </form>
      <hr className="my-4 border-neutral-300 dark:border-neutral-700" />
      <SettingsForm
        settings={env.settings}
        onChange={onSettings}
        onForget={onForget}
        baseUrl={env.server}
        keysAlwaysRemembered
        disclaimerHref={`${env.server}/#/about`}
      />
      <p className="mt-4 text-sm text-neutral-700 dark:text-neutral-300">{t("ext.privacy")}</p>
    </section>
  );
}

/**
 * What was checked. Texts of our own are kept as keys and translated when drawn: the panel switches
 * to the language of the checked text once the result arrives, after the subject was set.
 */
type Subject = {
  /** The page's own title or address (not translated). */
  label?: string;
  labelKey?: "ext.check.subjectSelection" | "ext.check.subjectScreenshot";
  url?: string;
  truncated?: boolean;
};

function CheckView({
  env,
  configured,
  onSetup,
}: {
  env: Env;
  configured: boolean;
  onSetup: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [run, dispatch] = useReducer(runReducer, { status: "idle" });
  const [subject, setSubject] = useState<Subject | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const envRef = useRef(env);
  envRef.current = env;
  const running = run.status === "running";

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (run.status === "done") void i18n.changeLanguage(run.result.language);
  }, [run, i18n]);

  const start = useCallback(
    (input: CheckInput, subj: Subject, stage: "reading" | "transcribing" = "reading") => {
      const e = envRef.current;
      abort.current?.abort();
      const ctl = new AbortController();
      abort.current = ctl;
      setProblem(null);
      setSubject(subj);
      dispatch(null);
      dispatch({ type: "stage", stage });
      void streamCheck(input, e.settings, dispatch, ctl.signal, e.server);
    },
    [],
  );

  const fail = (p: ReadProblem | string) =>
    setProblem(
      t(`ext.error.${p}`, { max: MAX_TEXT_CHARS, defaultValue: t("ext.error.cannotRead") }),
    );

  // A selection sent from the right-click menu.
  useEffect(() => {
    const take = (value: unknown) => {
      const job = parseJob(value);
      if (!job) return;
      void chrome.storage.session.remove(JOB_KEY);
      if (Date.now() - job.at > JOB_MAX_AGE_MS) return;
      if (job.text.length > MAX_TEXT_CHARS) return fail("tooLong");
      if (!configured) return;
      start(
        { text: job.text },
        { labelKey: "ext.check.subjectSelection", ...(job.pageUrl ? { url: job.pageUrl } : {}) },
      );
    };
    void chrome.storage.session.get(JOB_KEY).then((r) => take(r[JOB_KEY]));
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "session" && changes[JOB_KEY]?.newValue) take(changes[JOB_KEY].newValue);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [configured, start]);

  const checkSelection = async () => {
    setProblem(null);
    const r = await readSelection();
    if (!r.ok) return fail(r.problem);
    start({ text: r.value }, { labelKey: "ext.check.subjectSelection" });
  };
  const checkPage = async () => {
    setProblem(null);
    const r = await readPage();
    if (!r.ok) return fail(r.problem);
    start(
      { text: r.value.text },
      {
        label: r.value.title || r.value.url,
        ...(r.value.url ? { url: r.value.url } : {}),
        ...(r.value.truncated ? { truncated: true } : {}),
      },
    );
  };
  const checkScreenshot = async () => {
    setProblem(null);
    const r = await readScreenshot();
    if (!r.ok) return fail(r.problem);
    start(r.value, { labelKey: "ext.check.subjectScreenshot" }, "transcribing");
  };

  if (!configured)
    return (
      <section
        aria-labelledby="setup-h"
        className="mt-4 rounded-xl border border-dashed border-neutral-400 p-4"
      >
        <h2 id="setup-h" className="font-semibold">
          {t("ext.setup.title")}
        </h2>
        <p className="mt-1 text-sm">{t("ext.setup.body")}</p>
        <button
          type="button"
          onClick={onSetup}
          className="mt-3 rounded bg-blue-700 px-3 py-1 text-sm font-medium text-white"
        >
          {t("ext.setup.cta")}
        </button>
      </section>
    );

  const btn =
    "rounded border border-neutral-400 px-3 py-1.5 text-left text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-500 dark:hover:bg-neutral-800";
  return (
    <section className="mt-3">
      <p className="text-sm text-neutral-700 dark:text-neutral-300">{t("ext.check.intro")}</p>
      <div className="mt-2 flex flex-col gap-2">
        <button
          type="button"
          className={btn}
          disabled={running}
          onClick={() => void checkSelection()}
        >
          {t("ext.check.selection")}
        </button>
        <button type="button" className={btn} disabled={running} onClick={() => void checkPage()}>
          {t("ext.check.page")}
        </button>
        <button
          type="button"
          className={btn}
          disabled={running}
          onClick={() => void checkScreenshot()}
        >
          {t("ext.check.screenshot")}
        </button>
      </div>

      {run.status !== "done" && (
        <div className="mt-3">
          <Disclaimer variant="compact" href={`${env.server}/#/about`} />
        </div>
      )}

      <div aria-live="polite" className="mt-3">
        {problem && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 p-3 text-sm text-red-900 dark:bg-red-900/30 dark:text-red-100"
          >
            {problem}
          </p>
        )}
        {running && (
          <p role="status">
            {t(`stage.${run.stage}`)}
            {run.total > 0 && ` (${run.done}/${run.total})`}
          </p>
        )}
        {run.status === "error" && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 p-3 text-sm text-red-900 dark:bg-red-900/30 dark:text-red-100"
          >
            {run.kind === "ingest_failed"
              ? t(`ingest.${run.problem ?? "unknown"}`, { defaultValue: t("ingest.unknown") })
              : run.kind === "network"
                ? t("ext.error.permission")
                : t(`error.${run.kind}`, { defaultValue: t("error.generic") })}
          </p>
        )}
      </div>

      {run.status === "done" && (
        <>
          {subject && (
            <p className="mt-3 text-sm">
              <span className="font-medium">
                {subject.labelKey ? t(subject.labelKey) : subject.label}
              </span>
              {subject.url && (
                <span className="block break-all text-neutral-700 dark:text-neutral-300">
                  {subject.url}
                </span>
              )}
              {subject.truncated && <span className="block">{t("ext.check.pageTruncated")}</span>}
            </p>
          )}
          {run.result.meta.source && <SourceCard source={run.result.meta.source} />}
          <ResultView
            key={run.result.meta.createdAt}
            result={run.result}
            limitsHref={`${env.server}/#/limits`}
          />
        </>
      )}
    </section>
  );
}
