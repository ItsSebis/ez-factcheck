import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Disclaimer } from "@ez-factcheck/ui";
import { fetchLegal, type Legal } from "../lib/web-api";

/** A mailto link only for something that looks like a plain address; anything else is shown as text. */
const PLAIN_EMAIL = /^[^\s@<>"'?&#:,;()[\]\\]+@[^\s@<>"'?&#:,;()[\]\\]+\.[^\s@<>"'?&#:,;()[\]\\]+$/;
export function Mail({ address }: { address: string }) {
  return PLAIN_EMAIL.test(address) ? (
    <a className="text-blue-800 underline dark:text-blue-300" href={`mailto:${address}`}>
      {address}
    </a>
  ) : (
    <>{address}</>
  );
}

const PLACEHOLDER: Legal = {
  operatorName: "[Name des Betreibers / operator name]",
  street: "[Straße und Hausnummer]",
  postalCode: "[PLZ]",
  city: "[Ort]",
  country: "[Land]",
  email: "[E-Mail-Adresse]",
  hosting: "[Hosting: z. B. eigener Server in Deutschland / Cloudflare, Inc.]",
};

/**
 * Impressum and privacy policy. The operator's details come from the server (LEGAL_JSON); without
 * them the page shows marked placeholders and a warning, never invented details.
 */
export function LegalPage() {
  const { t } = useTranslation();
  const [state, setState] = useState<{ loaded: boolean; legal: Legal | undefined }>({
    loaded: false,
    legal: undefined,
  });
  useEffect(() => {
    let live = true;
    void fetchLegal().then((legal) => live && setState({ loaded: true, legal }));
    return () => {
      live = false;
    };
  }, []);
  if (!state.loaded)
    return (
      <p role="status" className="mt-6">
        {t("legal.loading")}
      </p>
    );

  const l = state.legal ?? PLACEHOLDER;
  const address = `${l.street}, ${l.postalCode} ${l.city}, ${l.country}`;
  const privacyEmail = l.privacyEmail ?? l.email;
  const h2 = "mt-8 text-xl font-semibold";
  const h3 = "mt-5 font-semibold";
  const privacyBlocks = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
  return (
    <article className="mt-6 max-w-prose">
      <h2 className="text-xl font-semibold">{t("legal.title")}</h2>
      {!state.legal && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-yellow-50 p-3 text-yellow-900 dark:bg-yellow-900/30 dark:text-yellow-100"
        >
          {t("legal.notConfigured")}
        </p>
      )}

      <h2 id="imprint" className={h2}>
        {t("legal.imprint")}
      </h2>
      <h3 className={h3}>{t("legal.imprint.provider")}</h3>
      <p className="mt-1">
        {l.operatorName}
        <br />
        {l.street}
        <br />
        {l.postalCode} {l.city}
        <br />
        {l.country}
      </p>
      <h3 className={h3}>{t("legal.imprint.contact")}</h3>
      <p className="mt-1">
        {t("legal.imprint.email")}: <Mail address={l.email} />
        {l.phone && (
          <>
            <br />
            {t("legal.imprint.phone")}: {l.phone}
          </>
        )}
      </p>
      <h3 className={h3}>{t("legal.imprint.responsible")}</h3>
      <p className="mt-1">
        {l.responsiblePerson ?? l.operatorName}, {address}
      </p>
      {l.vatId && (
        <>
          <h3 className={h3}>{t("legal.imprint.vat")}</h3>
          <p className="mt-1">{l.vatId}</p>
        </>
      )}

      <h2 id="disclaimer" className={h2}>
        {t("legal.disclaimer")}
      </h2>
      <Disclaimer variant="list" />
      <h3 className={h3}>{t("legal.disclaimer.content")}</h3>
      <p className="mt-1">{t("legal.disclaimer.content.t")}</p>

      <h2 id="privacy" className={h2}>
        {t("legal.privacy")}
      </h2>
      <p className="mt-1 text-sm text-neutral-700 dark:text-neutral-300">
        {t("legal.privacy.lang")}
      </p>
      {privacyBlocks.map((n) => (
        <section key={n}>
          <h3 className={h3}>{t(`legal.p${n}.h`)}</h3>
          <p className="mt-1">
            {n === 1 || n === 9
              ? t(`legal.p${n}.t`, { name: l.operatorName, address, email: privacyEmail })
              : t(`legal.p${n}.t`, { hosting: l.hosting })}
          </p>
        </section>
      ))}
    </article>
  );
}
