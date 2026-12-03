import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  adminToken,
  assess,
  decide,
  listSuggestions,
  reject,
  type AdminFailure,
  type Suggestion,
} from "../lib/admin";
import { safeHref } from "../lib/safe-url";
import type { Settings } from "../lib/settings";

const btn =
  "rounded border border-neutral-400 px-3 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-500 dark:hover:bg-neutral-800";
const field =
  "mt-1 w-full rounded border border-neutral-300 p-2 text-sm dark:border-neutral-600 dark:bg-neutral-900";

/**
 * Review of suggested sources (PLAN.md M5b). Everything shown here comes from search results and
 * sites that may promote themselves, so it is rendered as text only and links are http(s) only.
 */
export function AdminPage({ settings }: { settings: Settings }) {
  const { t } = useTranslation();
  const [token, setToken] = useState(adminToken.get());
  const [items, setItems] = useState<Suggestion[] | null>(null);
  const [problem, setProblem] = useState<AdminFailure | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (tok: string) => {
    setBusy(true);
    const res = await listSuggestions(tok);
    setBusy(false);
    if (res.ok) {
      adminToken.set(tok);
      setItems(res.value.suggestions);
      setProblem(null);
    } else {
      setItems(null);
      setProblem(res.failure);
    }
  }, []);

  return (
    <section aria-labelledby="admin-h" className="mt-6">
      <h2 id="admin-h" className="text-xl font-semibold">
        {t("admin.title")}
      </h2>
      <p className="mt-1 text-sm text-neutral-700 dark:text-neutral-300">{t("admin.intro")}</p>
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void load(token.trim());
        }}
      >
        <div>
          <label htmlFor="admin-token" className="block text-sm font-medium">
            {t("admin.token")}
          </label>
          <input
            id="admin-token"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            className="mt-1 w-72 rounded border border-neutral-300 p-2 dark:border-neutral-600 dark:bg-neutral-900"
          />
        </div>
        <button
          type="submit"
          disabled={busy || !token.trim()}
          className="rounded bg-blue-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {t("admin.load")}
        </button>
      </form>
      {problem && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-red-50 p-3 text-red-900 dark:bg-red-900/30 dark:text-red-100"
        >
          {t(`admin.problem.${problem}`)}
        </p>
      )}
      {items && items.length === 0 && <p className="mt-4">{t("admin.empty")}</p>}
      {items && items.length > 0 && (
        <ul className="mt-4 space-y-4">
          {items.map((s) => (
            <Entry
              key={s.host}
              s={s}
              token={token.trim()}
              settings={settings}
              onChange={(next) =>
                setItems((cur) => cur?.map((x) => (x.host === next.host ? next : x)) ?? null)
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
}

export function Entry({
  s,
  token,
  settings,
  onChange,
}: {
  s: Suggestion;
  token: string;
  settings: Settings;
  onChange: (s: Suggestion) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<"accept" | "block" | null>(null);
  const [yaml, setYaml] = useState<{ text: string; section: string } | null>(null);
  const a = s.assessment;
  const [tier, setTier] = useState(a && a.proposedTier !== "unclear" ? a.proposedTier : "2");
  const [region, setRegion] = useState(
    a && a.proposedRegion !== "unclear" ? a.proposedRegion : "int",
  );
  const [rationale, setRationale] = useState("");
  const [evidence, setEvidence] = useState(a?.evidence[0]?.url ?? safeHref(s.exampleUrl) ?? "");
  const href = safeHref(s.exampleUrl);
  const pending = s.status === "pending";

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNote("");
    await fn();
    setBusy(false);
  };

  return (
    <li className="rounded-xl border border-neutral-300 p-4 dark:border-neutral-600">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-lg font-semibold">{s.host}</h3>
        <span className="text-sm">{t("admin.hits", { count: s.hits })}</span>
        <span className="rounded bg-neutral-100 px-2 text-sm dark:bg-neutral-800">
          {t(`admin.status.${s.status}`)}
        </span>
      </div>
      <p className="mt-1 text-sm text-neutral-700 dark:text-neutral-300">
        {t("admin.seen", {
          first: new Date(s.firstSeen).toLocaleDateString(),
          last: new Date(s.lastSeen).toLocaleDateString(),
        })}
      </p>
      <p className="mt-1 text-sm">
        {t("admin.example")}:{" "}
        {href ? (
          <a
            className="text-blue-800 underline dark:text-blue-300"
            href={href}
            rel="noreferrer noopener"
            target="_blank"
          >
            {s.exampleTitle}
          </a>
        ) : (
          s.exampleTitle
        )}
      </p>

      {a ? (
        <div className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm dark:bg-neutral-800">
          <p className="font-medium">{t("admin.hint")}</p>
          <p className="mt-1">{a.summary}</p>
          <dl className="mt-2 grid gap-1">
            {(
              [
                ["neutrality", a.neutrality],
                ["trackRecord", a.trackRecord],
                ["transparency", a.transparency],
                ["nature", a.nature],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt className="inline font-medium">{t(`admin.a.${k}`)}: </dt>
                <dd className="inline">{v}</dd>
              </div>
            ))}
            <div>
              <dt className="inline font-medium">{t("admin.a.proposal")}: </dt>
              <dd className="inline">
                {t("admin.a.tier", { tier: a.proposedTier })}, {a.proposedRegion}
              </dd>
            </div>
          </dl>
          {a.evidence.length > 0 ? (
            <ul className="mt-2 space-y-1">
              {a.evidence.map((e, i) => {
                const h = safeHref(e.url);
                return (
                  <li key={i}>
                    <blockquote className="border-l-2 border-neutral-400 pl-2 italic">
                      {e.quote}
                    </blockquote>
                    <span className="text-xs">
                      {t(`admin.a.${e.about}`)} ·{" "}
                      {h ? (
                        <a
                          className="text-blue-800 underline dark:text-blue-300"
                          href={h}
                          rel="noreferrer noopener"
                          target="_blank"
                        >
                          {e.url}
                        </a>
                      ) : (
                        e.url
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-2">{t("admin.a.noEvidence")}</p>
          )}
          <p className="mt-2 text-xs">
            {t("admin.a.meta", { pages: a.pagesRead, dropped: a.droppedQuotes })}
          </p>
        </div>
      ) : null}

      {pending && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className={btn}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const res = await assess(token, s.host, settings);
                if (res.ok) onChange(res.value.suggestion);
                else
                  setNote(
                    t(`admin.problem.${res.failure}`) +
                      (res.failure === "invalid" ? ` ${res.message}` : ""),
                  );
              })
            }
          >
            {a ? t("admin.reassess") : t("admin.assess")}
          </button>
          <button
            type="button"
            className={btn}
            onClick={() => setMode(mode === "accept" ? null : "accept")}
          >
            {t("admin.accept")}
          </button>
          <button
            type="button"
            className={btn}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const res = await reject(token, s.host);
                if (res.ok) onChange({ ...s, status: "rejected" });
                else setNote(t(`admin.problem.${res.failure}`));
              })
            }
          >
            {t("admin.reject")}
          </button>
          <button
            type="button"
            className={btn}
            onClick={() => setMode(mode === "block" ? null : "block")}
          >
            {t("admin.block")}
          </button>
        </div>
      )}

      {pending && mode && (
        <form
          className="mt-3 grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const body =
                mode === "accept"
                  ? { tier: Number(tier), region, rationale, evidence }
                  : { rationale, evidence };
              const res = await decide(token, s.host, mode, body);
              if (res.ok) {
                setYaml({ text: res.value.yaml, section: res.value.section });
                onChange({ ...s, status: mode === "accept" ? "accepted" : "blocked" });
                setMode(null);
              } else setNote(`${t(`admin.problem.${res.failure}`)} ${res.message}`);
            });
          }}
        >
          {mode === "accept" && (
            <div className="flex gap-3">
              <div>
                <label htmlFor={`tier-${s.host}`} className="block text-sm">
                  {t("admin.tier")}
                </label>
                <select
                  id={`tier-${s.host}`}
                  value={tier}
                  onChange={(e) => setTier(e.target.value)}
                  className={field}
                >
                  {["1", "2", "3"].map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`region-${s.host}`} className="block text-sm">
                  {t("admin.region")}
                </label>
                <select
                  id={`region-${s.host}`}
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  className={field}
                >
                  {["de", "eu", "int", "us", "uk"].map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
          <div>
            <label htmlFor={`why-${s.host}`} className="block text-sm">
              {t("admin.rationale")}
            </label>
            <textarea
              id={`why-${s.host}`}
              rows={3}
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              className={field}
            />
          </div>
          <div>
            <label htmlFor={`ev-${s.host}`} className="block text-sm">
              {t("admin.evidence")}
            </label>
            <input
              id={`ev-${s.host}`}
              type="url"
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              className={field}
            />
          </div>
          <div>
            <button
              type="submit"
              disabled={busy}
              className="rounded bg-blue-700 px-3 py-1 text-sm font-medium text-white disabled:opacity-50"
            >
              {mode === "accept" ? t("admin.makeSource") : t("admin.makeBlock")}
            </button>
          </div>
        </form>
      )}

      {yaml && (
        <div className="mt-3">
          <label htmlFor={`yaml-${s.host}`} className="block text-sm font-medium">
            {t("admin.yaml", { section: yaml.section })}
          </label>
          <textarea
            id={`yaml-${s.host}`}
            readOnly
            rows={7}
            value={yaml.text}
            onFocus={(e) => e.currentTarget.select()}
            className={`${field} font-mono`}
          />
          <p className="mt-1 text-sm">{t("admin.yamlHelp")}</p>
        </div>
      )}
      {note && (
        <p role="alert" className="mt-2 text-sm text-red-800 dark:text-red-200">
          {note}
        </p>
      )}
    </li>
  );
}
