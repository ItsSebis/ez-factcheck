import { useState } from "react";
import { useTranslation } from "react-i18next";
import { download } from "../lib/export";
import type { Settings } from "../lib/settings";
import {
  MAX_CODE_LENGTH,
  PASSPHRASE_MIN_LENGTH,
  TransferError,
  applyPayload,
  exportSettings,
  generatePassphrase,
  importSettings,
} from "../lib/transfer";

const input =
  "mt-1 w-full rounded border border-neutral-300 p-2 dark:border-neutral-600 dark:bg-neutral-900";
const button = "rounded border px-3 py-1.5 text-sm disabled:opacity-50";

type Note = { kind: "ok" | "error"; text: string } | null;

/**
 * "Move settings to another device": an encrypted code the user copies or saves, never sent anywhere.
 * The passphrase and the code live in this component's state only and are cleared after use.
 */
export function TransferPanel({
  settings,
  onChange,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [expPass, setExpPass] = useState("");
  const [code, setCode] = useState("");
  const [expNote, setExpNote] = useState<Note>(null);
  const [impCode, setImpCode] = useState("");
  const [impPass, setImpPass] = useState("");
  const [impNote, setImpNote] = useState<Note>(null);

  const problem = (e: unknown) =>
    t(`transfer.problem.${e instanceof TransferError ? e.problem : "generic"}`, {
      min: PASSPHRASE_MIN_LENGTH,
    });

  const canExport =
    settings.llmKey.trim() !== "" ||
    settings.searchKey.trim() !== "" ||
    settings.searchUrl.trim() !== "";

  const doExport = async () => {
    setBusy(true);
    setExpNote(null);
    try {
      setCode(await exportSettings(settings, expPass));
      setExpNote({ kind: "ok", text: t("transfer.export.done") });
    } catch (e) {
      setCode("");
      setExpNote({ kind: "error", text: problem(e) });
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setExpNote({ kind: "ok", text: t("transfer.export.copied") });
    } catch {
      setExpNote({ kind: "error", text: t("transfer.export.copyFailed") });
    }
  };
  const doImport = async () => {
    setBusy(true);
    setImpNote(null);
    try {
      const p = await importSettings(impCode, impPass);
      onChange(applyPayload(settings, p));
      setImpCode("");
      setImpPass("");
      setImpNote({ kind: "ok", text: t("transfer.import.done") });
    } catch (e) {
      setImpNote({ kind: "error", text: problem(e) });
    } finally {
      setBusy(false);
    }
  };
  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_CODE_LENGTH)
      return setImpNote({ kind: "error", text: problem(new TransferError("not_a_code")) });
    setImpCode(await file.text());
    setImpNote(null);
  };

  const noteClass = (n: NonNullable<Note>) =>
    n.kind === "ok"
      ? "mt-2 text-sm text-green-900 dark:text-green-200"
      : "mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-900 dark:bg-red-900/30 dark:text-red-100";

  return (
    <section aria-labelledby="transfer-h" className="mt-8 border-t pt-4">
      <h3 id="transfer-h" className="text-lg font-semibold">
        {t("transfer.title")}
      </h3>
      <p className="mt-1 text-sm text-neutral-700 dark:text-neutral-300">{t("transfer.intro")}</p>
      <p
        role="note"
        className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-950 dark:bg-amber-900/30 dark:text-amber-100"
      >
        {t("transfer.warning")}
      </p>

      <h4 className="mt-4 font-medium">{t("transfer.export.title")}</h4>
      <label htmlFor="tx-pass" className="mt-2 block text-sm">
        {t("transfer.passphrase", { min: PASSPHRASE_MIN_LENGTH })}
      </label>
      <div className="flex gap-2">
        <input
          id="tx-pass"
          name="export-passphrase"
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={expPass}
          onChange={(e) => setExpPass(e.target.value)}
          className={input}
        />
        <button
          type="button"
          className={`${button} mt-1 shrink-0`}
          onClick={() => setExpPass(generatePassphrase())}
        >
          {t("transfer.generate")}
        </button>
      </div>
      <p className="mt-1 text-sm text-neutral-700 dark:text-neutral-300">
        {t("transfer.passphraseHelp")}
      </p>
      <button
        type="button"
        className={`${button} mt-2 bg-blue-700 text-white`}
        disabled={busy || !canExport}
        onClick={() => void doExport()}
      >
        {t("transfer.export.create")}
      </button>
      {!canExport && <p className="mt-1 text-sm">{t("transfer.export.nothing")}</p>}
      {code && (
        <div className="mt-2">
          <label htmlFor="tx-code" className="block text-sm">
            {t("transfer.export.code")}
          </label>
          <textarea
            id="tx-code"
            readOnly
            rows={4}
            value={code}
            spellCheck={false}
            className={`${input} font-mono text-xs`}
            onFocus={(e) => e.currentTarget.select()}
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={button} onClick={() => void copy()}>
              {t("transfer.export.copy")}
            </button>
            <button
              type="button"
              className={button}
              onClick={() =>
                download(
                  "ez-factcheck-settings.txt",
                  new Blob([`${code}\n`], { type: "text/plain" }),
                )
              }
            >
              {t("transfer.export.save")}
            </button>
            <button
              type="button"
              className={button}
              onClick={() => {
                setCode("");
                setExpPass("");
                setExpNote(null);
              }}
            >
              {t("transfer.export.hide")}
            </button>
          </div>
        </div>
      )}
      <div aria-live="polite">
        {expNote && (
          <p role={expNote.kind === "error" ? "alert" : "status"} className={noteClass(expNote)}>
            {expNote.text}
          </p>
        )}
      </div>

      <h4 className="mt-6 font-medium">{t("transfer.import.title")}</h4>
      <label htmlFor="tx-in" className="mt-2 block text-sm">
        {t("transfer.import.code")}
      </label>
      <textarea
        id="tx-in"
        rows={3}
        value={impCode}
        onChange={(e) => setImpCode(e.target.value)}
        spellCheck={false}
        autoComplete="off"
        className={`${input} font-mono text-xs`}
      />
      <label htmlFor="tx-file" className="mt-2 block text-sm">
        {t("transfer.import.file")}
      </label>
      <input
        id="tx-file"
        type="file"
        accept=".txt,text/plain"
        onChange={(e) => void pickFile(e.target.files?.[0])}
        className="mt-1 block w-full text-sm file:mr-3 file:cursor-pointer file:rounded file:border file:border-neutral-400 file:bg-white file:px-3 file:py-1 file:text-sm file:text-neutral-900 hover:file:bg-neutral-100 dark:file:border-neutral-500 dark:file:bg-neutral-800 dark:file:text-neutral-100 dark:hover:file:bg-neutral-700"
      />
      <label htmlFor="tx-ipass" className="mt-2 block text-sm">
        {t("transfer.import.passphrase")}
      </label>
      <input
        id="tx-ipass"
        name="import-passphrase"
        type="password"
        autoComplete="off"
        value={impPass}
        onChange={(e) => setImpPass(e.target.value)}
        className={input}
      />
      <button
        type="button"
        className={`${button} mt-2 bg-blue-700 text-white`}
        disabled={busy || impCode.trim() === "" || impPass === ""}
        onClick={() => void doImport()}
      >
        {t("transfer.import.do")}
      </button>
      <div aria-live="polite">
        {impNote && (
          <p role={impNote.kind === "error" ? "alert" : "status"} className={noteClass(impNote)}>
            {impNote.text}
          </p>
        )}
      </div>
    </section>
  );
}
