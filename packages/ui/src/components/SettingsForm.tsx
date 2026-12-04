import { PROVIDER_PRESETS, type ModelRole } from "@ez-factcheck/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchServerOffers, testKey, type ServerOffers, type TestKeyResponse } from "../lib/api";
import { Disclaimer } from "./Disclaimer";
import { TransferPanel } from "./TransferPanel";
import {
  DEFAULT_SETTINGS,
  PROVIDER_NAMES,
  SEARCH_PROVIDER_NAMES,
  hasLlmKey,
  type ProviderName,
  type SearchProviderName,
  type Settings,
} from "../lib/settings";

type TestState =
  | { status: "idle" }
  | { status: "testing" }
  | { status: "result"; value: TestKeyResponse }
  | { status: "failed"; message: string };

/** Name and sign-up page of each search provider. The key page is where the user gets a key. */
const SEARCH_PROVIDERS: Record<SearchProviderName, { label: string; signupUrl: string }> = {
  tavily: { label: "Tavily", signupUrl: "https://app.tavily.com" },
  brave: { label: "Brave Search", signupUrl: "https://api-dashboard.search.brave.com" },
  // No sign-up: the user runs it. The link goes to the project's own setup documentation.
  searxng: { label: "SearXNG", signupUrl: "https://docs.searxng.org/admin/installation.html" },
};
const NOTE_KEY: Record<SearchProviderName, string> = {
  tavily: "settings.searchTavilyNote",
  brave: "settings.searchBraveNote",
  searxng: "settings.searchSearxngNote",
};

const ROLES: ModelRole[] = ["extract", "verify", "judge"];
const input =
  "mt-1 w-full rounded border border-neutral-300 p-2 dark:border-neutral-600 dark:bg-neutral-900";

export function SettingsForm({
  settings,
  onChange,
  onForget,
  baseUrl = "",
  keysAlwaysRemembered = false,
  disclaimerHref,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onForget: () => void;
  /** Backend address for "Test key". Empty: this page's own origin. */
  baseUrl?: string;
  /** The extension keeps keys in its own storage on this device, so the "remember" choice is not offered. */
  keysAlwaysRemembered?: boolean;
  /** Where "full disclaimer" leads. */
  disclaimerHref?: string;
}) {
  const { t } = useTranslation();
  const [test, setTest] = useState<TestState>({ status: "idle" });
  const preset = PROVIDER_PRESETS[settings.provider];
  const searchPreset = SEARCH_PROVIDERS[settings.searchProvider];
  const searx = settings.searchProvider === "searxng";
  // What this server can do (SearXNG needs a server that can fetch safely; not on Cloudflare Workers).
  const [offers, setOffers] = useState<ServerOffers | null>(null);
  useEffect(() => {
    let live = true;
    void fetchServerOffers(baseUrl).then((o) => live && setOffers(o));
    return () => {
      live = false;
    };
  }, [baseUrl]);
  const searxOk = offers === null || offers.searxng.enabled;

  const set = (patch: Partial<Settings>) => {
    setTest({ status: "idle" });
    onChange({ ...settings, ...patch });
  };

  const runTest = async () => {
    setTest({ status: "testing" });
    const res = await testKey(settings, baseUrl);
    setTest(
      res.ok
        ? { status: "result", value: res.value }
        : { status: "failed", message: res.failure.message },
    );
  };

  return (
    <section aria-labelledby="settings-h" className="mt-6">
      <h2 id="settings-h" className="text-xl font-semibold">
        {t("settings.title")}
      </h2>
      <p className="mt-1 text-neutral-600 dark:text-neutral-300">{t("settings.intro")}</p>
      <div className="mt-2">
        <Disclaimer variant="compact" href={disclaimerHref} />
      </div>

      <div className="mt-4">
        <label htmlFor="provider" className="font-medium">
          {t("settings.provider")}
        </label>
        <select
          id="provider"
          value={settings.provider}
          onChange={(e) =>
            set({ provider: e.target.value as ProviderName, models: DEFAULT_SETTINGS.models })
          }
          className={input}
        >
          {PROVIDER_NAMES.map((p) => (
            <option key={p} value={p}>
              {PROVIDER_PRESETS[p].label}
            </option>
          ))}
        </select>
      </div>

      <form className="mt-4" onSubmit={(e) => e.preventDefault()}>
        <PasswordManagerName value={`EZ-Factcheck ${preset.label}`} />
        <label htmlFor="llm-key" className="font-medium">
          {t("settings.llmKey")}
        </label>
        <input
          id="llm-key"
          name="llm-api-key"
          type="password"
          autoComplete="current-password"
          spellCheck={false}
          value={settings.llmKey}
          onChange={(e) => set({ llmKey: e.target.value })}
          className={input}
        />
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
          {t("settings.llmKeyHelp")}{" "}
          <a
            className="underline"
            href={preset.signupUrl}
            target="_blank"
            rel="noreferrer noopener"
          >
            {t("settings.getKey", { provider: preset.label })}
          </a>
        </p>
      </form>

      <div className="mt-4">
        <label htmlFor="search-provider" className="font-medium">
          {t("settings.searchProvider")}
        </label>
        <select
          id="search-provider"
          value={settings.searchProvider}
          onChange={(e) => set({ searchProvider: e.target.value as SearchProviderName })}
          className={input}
        >
          {SEARCH_PROVIDER_NAMES.map((p) => (
            <option key={p} value={p} disabled={p === "searxng" && !searxOk && !searx}>
              {p === "searxng" ? t("settings.searchSearxngLabel") : SEARCH_PROVIDERS[p].label}
            </option>
          ))}
        </select>
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
          {t(NOTE_KEY[settings.searchProvider])}
        </p>
        {searx && !searxOk && (
          <p role="alert" className="mt-1 text-sm text-red-800 dark:text-red-200">
            {t("settings.searxUnavailable")}
          </p>
        )}
        {searx && searxOk && offers && !offers.searxng.allowPrivate && (
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
            {t("settings.searxPublicOnly")}
          </p>
        )}
      </div>

      {searx && (
        <div className="mt-4">
          <label htmlFor="search-url" className="font-medium">
            {t("settings.searxUrl")}
          </label>
          <input
            id="search-url"
            name="searxng-url"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://search.example.org"
            value={settings.searchUrl}
            onChange={(e) => set({ searchUrl: e.target.value })}
            className={input}
          />
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
            {t("settings.searxUrlHelp")}{" "}
            <a
              className="underline"
              href={searchPreset.signupUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              {t("settings.searxSetup")}
            </a>
          </p>
        </div>
      )}

      <form className="mt-4" onSubmit={(e) => e.preventDefault()}>
        <PasswordManagerName value={`EZ-Factcheck ${searchPreset.label}`} />
        <label htmlFor="search-key" className="font-medium">
          {t(searx ? "settings.searxKey" : "settings.searchKey")}
        </label>
        <input
          id="search-key"
          name="search-api-key"
          type="password"
          autoComplete="current-password"
          spellCheck={false}
          value={settings.searchKey}
          onChange={(e) => set({ searchKey: e.target.value })}
          className={input}
        />
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
          {searx ? (
            t("settings.searxKeyHelp")
          ) : (
            <>
              {t("settings.searchKeyHelp")}{" "}
              <a
                className="underline"
                href={searchPreset.signupUrl}
                target="_blank"
                rel="noreferrer noopener"
              >
                {t("settings.getKey", { provider: searchPreset.label })}
              </a>
            </>
          )}
        </p>
      </form>
      <p className="mt-3 rounded-lg bg-neutral-100 p-2 text-sm dark:bg-neutral-800">
        {t("settings.scopedKey")}{" "}
        <a
          className="text-blue-800 underline dark:text-blue-300"
          href="https://github.com/ItsSebis/ez-factcheck/blob/main/docs/api-keys.md"
          target="_blank"
          rel="noreferrer noopener"
        >
          {t("settings.scopedKeyLink")}
        </a>
      </p>

      <fieldset className="mt-6">
        <legend className="font-medium">{t("settings.models")}</legend>
        <p className="text-sm text-neutral-600 dark:text-neutral-300">{t("settings.modelsHelp")}</p>
        {ROLES.map((role) => (
          <div key={role} className="mt-2">
            <label htmlFor={`model-${role}`} className="text-sm">
              {t(`settings.role.${role}`)}
            </label>
            <input
              id={`model-${role}`}
              value={settings.models[role]}
              placeholder={preset.models[role]}
              onChange={(e) => set({ models: { ...settings.models, [role]: e.target.value } })}
              className={input}
              spellCheck={false}
            />
          </div>
        ))}
      </fieldset>

      <div className="mt-6 rounded-lg bg-neutral-100 p-3 dark:bg-neutral-800">
        {!keysAlwaysRemembered && (
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={settings.remember}
              onChange={(e) => set({ remember: e.target.checked })}
              className="mt-1"
            />
            <span>
              <span className="font-medium">{t("settings.remember")}</span>
              <span className="block text-sm text-neutral-600 dark:text-neutral-300">
                {settings.remember ? t("settings.rememberOn") : t("settings.rememberOff")}
              </span>
            </span>
          </label>
        )}
        <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-300">
          {t("settings.privacy")}
        </p>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void runTest()}
          disabled={!hasLlmKey(settings) || test.status === "testing"}
          className="rounded bg-blue-600 px-4 py-2 font-medium text-white disabled:opacity-50"
        >
          {t("settings.test")}
        </button>
        <button type="button" onClick={onForget} className="rounded border px-4 py-2">
          {t("settings.forget")}
        </button>
      </div>

      <div aria-live="polite" className="mt-3">
        {test.status === "testing" && <p role="status">{t("settings.testing")}</p>}
        {test.status === "failed" && (
          <p role="alert" className="text-red-800 dark:text-red-200">
            {test.message}
          </p>
        )}
        {test.status === "result" && (
          <TestResult value={test.value} searchLabel={searchPreset.label} />
        )}
      </div>

      <TransferPanel settings={settings} onChange={onChange} />
    </section>
  );
}

/**
 * Password managers file a saved secret under a user name. The key fields have none, so each form
 * carries a fixed, read-only one (the service name): the manager can then offer to save the key
 * and to fill it on another device. Not meant for people: out of the tab order and hidden visually.
 */
function PasswordManagerName({ value }: { value: string }) {
  return (
    <input
      type="text"
      name="username"
      autoComplete="username"
      value={value}
      readOnly
      tabIndex={-1}
      aria-hidden="true"
      className="sr-only"
    />
  );
}

function TestResult({ value, searchLabel }: { value: TestKeyResponse; searchLabel: string }) {
  const { t } = useTranslation();
  const line = (label: string, p: { ok: true } | { ok: false; kind: string; message: string }) => (
    <li key={label}>
      <span aria-hidden="true">{p.ok ? "✓" : "✗"}</span>{" "}
      <span className="font-medium">{label}</span>:{" "}
      {p.ok ? t("settings.works") : t(`error.${p.kind}`, { defaultValue: p.message })}
    </li>
  );
  return (
    <div>
      <p className="font-medium">{value.ok ? t("settings.allWorks") : t("settings.someFailed")}</p>
      <ul className="mt-1 space-y-1 text-sm">
        {Object.entries(value.llm).map(([label, p]) => line(label, p))}
        {value.search && line(searchLabel, value.search)}
      </ul>
      {value.warnings.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-sm text-yellow-900 dark:text-yellow-100">
          {value.warnings.map((w) => (
            <li key={w}>{t(`warn.${w}`)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
