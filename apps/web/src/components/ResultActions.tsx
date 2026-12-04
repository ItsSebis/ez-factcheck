import type { Result } from "@ez-factcheck/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  canvasToPng,
  download,
  drawCard,
  exportFileName,
  toDebugReport,
  toJson,
  toMarkdown,
  type DebugLog,
  type T,
} from "@ez-factcheck/ui";
import {
  createShare,
  deleteShare,
  fetchShareConfig,
  type ShareConfig,
  type Shared,
} from "../lib/web-api";

const btn =
  "rounded border border-neutral-400 px-3 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-500 dark:hover:bg-neutral-800";

/** Link a visitor can open: the app's own address plus the hash route. */
export function shareUrl(id: string): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}#/r/${id}`;
}

export function ResultActions({
  result,
  canShare = true,
  debug,
}: {
  result: Result;
  canShare?: boolean;
  /** The events of this run: only a fresh check has them, a shared result does not. */
  debug?: { log: DebugLog; stats: { searches: number; searchCredits: number } };
}) {
  const { t, i18n } = useTranslation();
  const fixedT = i18n.getFixedT(result.language);
  const fixed: T = (key, opts) => String(fixedT(key, opts as never));
  const [note, setNote] = useState("");
  const [cfg, setCfg] = useState<ShareConfig | null>(null);
  const [ttl, setTtl] = useState(7);
  const [shared, setShared] = useState<Shared | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (!canShare) return;
    let live = true;
    void fetchShareConfig().then((c) => {
      if (!live) return;
      setCfg(c);
      setTtl(c.defaultTtlDays || 7);
    });
    return () => {
      live = false;
    };
  }, [canShare]);

  const say = (key: string) => setNote(t(key));

  const copyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(toMarkdown(result, fixed));
      say("actions.copied");
    } catch {
      say("actions.copyFailed");
    }
  };
  const saveJson = () =>
    download(
      exportFileName(result, "json"),
      new Blob([toJson(result)], { type: "application/json" }),
    );
  const saveDebug = () =>
    download(
      exportFileName(result, "json").replace(/\.json$/, "-debug.json"),
      new Blob(
        [
          toDebugReport(
            result,
            debug?.log ?? { warnings: [], diagnostics: [], details: [] },
            debug?.stats,
            {
              app: window.location.origin,
              userAgent: navigator.userAgent,
            },
          ),
        ],
        { type: "application/json" },
      ),
    );
  const saveCard = async () => {
    try {
      const canvas = document.createElement("canvas");
      drawCard(canvas, result, fixed);
      download(exportFileName(result, "png"), await canvasToPng(canvas));
    } catch {
      say("actions.cardFailed");
    }
  };

  const options = [1, 7, 30, 90].filter((d) => d <= (cfg?.maxTtlDays ?? 0));
  if (cfg && options.length > 0 && !options.includes(cfg.maxTtlDays) && cfg.maxTtlDays < 90)
    options.push(cfg.maxTtlDays);

  const create = async () => {
    setBusy(true);
    setProblem("");
    const res = await createShare(result, ttl);
    setBusy(false);
    if (res.ok) setShared(res.value);
    else setProblem(t(`error.${res.failure.kind}`, { defaultValue: t("share.failed") }));
  };
  const remove = async () => {
    if (!shared) return;
    setBusy(true);
    const ok = await deleteShare(shared.id, shared.deleteToken);
    setBusy(false);
    if (ok) {
      setShared(null);
      say("share.deleted");
    } else setProblem(t("share.deleteFailed"));
  };
  const copyLink = async () => {
    if (!shared) return;
    try {
      await navigator.clipboard.writeText(shareUrl(shared.id));
      say("actions.copied");
    } catch {
      say("actions.copyFailed");
    }
  };

  return (
    <section aria-labelledby="actions-h" className="no-print mt-6">
      <h2 id="actions-h" className="text-lg font-semibold">
        {t("actions.title")}
      </h2>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={() => void copyMarkdown()}>
          {t("actions.copyMarkdown")}
        </button>
        <button type="button" className={btn} onClick={saveJson}>
          {t("actions.json")}
        </button>
        {debug && (
          <button type="button" className={btn} onClick={saveDebug} title={t("actions.debugHint")}>
            {t("actions.debug")}
          </button>
        )}
        <button type="button" className={btn} onClick={() => void saveCard()}>
          {t("actions.card")}
        </button>
        <button type="button" className={btn} onClick={() => window.print()}>
          {t("actions.print")}
        </button>
      </div>
      <p role="status" className="mt-1 min-h-5 text-sm text-neutral-600 dark:text-neutral-300">
        {note}
      </p>

      {canShare && cfg?.enabled && (
        <div className="mt-2 rounded-lg border border-neutral-300 p-3 dark:border-neutral-600">
          <h3 className="font-medium">{t("share.title")}</h3>
          {shared ? (
            <div className="mt-2">
              <label htmlFor="share-url" className="text-sm">
                {t("share.link")}
              </label>
              <input
                id="share-url"
                readOnly
                value={shareUrl(shared.id)}
                onFocus={(e) => e.currentTarget.select()}
                className="mt-1 w-full rounded border border-neutral-300 p-2 text-sm dark:border-neutral-600 dark:bg-neutral-900"
              />
              <p className="mt-1 text-sm">
                {t("share.expires", {
                  date: new Date(shared.expiresAt).toLocaleDateString(i18n.language),
                })}
              </p>
              <div className="mt-2 flex gap-2">
                <button type="button" className={btn} onClick={() => void copyLink()}>
                  {t("share.copy")}
                </button>
                <button type="button" className={btn} disabled={busy} onClick={() => void remove()}>
                  {t("share.delete")}
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="mt-1 text-sm text-neutral-700 dark:text-neutral-200">
                {t("share.privacy")}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label htmlFor="share-ttl" className="text-sm">
                  {t("share.keepFor")}
                </label>
                <select
                  id="share-ttl"
                  value={ttl}
                  onChange={(e) => setTtl(Number(e.target.value))}
                  className="rounded border border-neutral-300 p-1 text-sm dark:border-neutral-600 dark:bg-neutral-900"
                >
                  {options.map((d) => (
                    <option key={d} value={d}>
                      {t("share.days", { count: d })}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void create()}
                  className="rounded bg-blue-700 px-3 py-1 text-sm font-medium text-white disabled:opacity-50"
                >
                  {t("share.create")}
                </button>
              </div>
            </>
          )}
          {problem && (
            <p role="alert" className="mt-2 text-sm text-red-800 dark:text-red-200">
              {problem}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
