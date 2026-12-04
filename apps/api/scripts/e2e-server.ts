/**
 * Server for the browser end-to-end test (apps/web/e2e): the real app on one port, serving the
 * built web app too, with a scripted fake provider and fake search behind it. Nothing leaves the
 * machine. The fake answers by the name of the structured-output schema the pipeline asks for.
 *
 *   PORT=8799 pnpm --filter @ez-factcheck/api e2e-server   (build the web app first)
 */
import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono } from "hono";
import { parseSourcePolicy } from "@ez-factcheck/core";
import { createApp } from "../src/app.js";
import { parseEnv } from "../src/env.js";
import { staticRoute } from "../src/static.js";

const policy = parseSourcePolicy(
  readFileSync(new URL("../../../config/sources.yaml", import.meta.url), "utf8"),
);
const CLAIM = "Die Arbeitslosenquote lag 2023 bei 5,7 Prozent.";
const OPINION = "Das ist eine Katastrophe für unser Land.";
const PASSAGE = "Die Arbeitslosenquote lag im Jahresdurchschnitt 2023 bei 5,7 Prozent.";

const answers: Record<string, unknown> = {
  segment: {
    language: "de",
    statements: [
      {
        quote: CLAIM,
        type: "fact_claim",
        claim: "Die Arbeitslosenquote in Deutschland lag 2023 bei 5,7 Prozent.",
        checkable: true,
        ref_period: "2023",
        search_query: "Arbeitslosenquote Deutschland 2023",
        opinion_kind: null,
        rationale: "Zahl",
      },
      {
        quote: OPINION,
        type: "opinion",
        claim: null,
        checkable: false,
        ref_period: null,
        search_query: null,
        opinion_kind: "value_judgment",
        rationale: "Wertung",
      },
    ],
  },
  evidence: {
    sources: [
      {
        id: "1",
        stance: "supports",
        passage: PASSAGE,
        missing_context: null,
        published: null,
        cites_origin: null,
      },
    ],
  },
  transcribe: {
    readable: true,
    text: `${CLAIM} ${OPINION}`,
    platform: "X",
    author: "Erika Beispiel",
    handle: null,
    date: "14:32 · 5. März 2024",
    engagement: null,
    context: null,
    uncertain: false,
  },
  judge: { supports_verdict: true, reason: "Zahl und Jahr passen." },
  opinions: {
    opinions: [
      {
        id: "o1",
        assumption: "Arbeitslosigkeit ist ein Maßstab für Erfolg.",
        how_to_weigh: ["Vergleichswerte"],
        how_to_criticise: ["Definition"],
        questions: ["Verglichen womit?"],
      },
    ],
  },
  neutrality: { phrases: ["Katastrophe"], score: 60 },
  query: { query: "Erwerbslosenquote 2023 Statistik" },
};

/** A text containing this marker gets a claim that no listed source covers (for the source-suggestion flow). */
const NO_SOURCE = "KEINE-QUELLE";
const noSourceSegment = {
  language: "de",
  statements: [
    {
      quote: `Das Verfahren ${NO_SOURCE} wurde 2019 eingeführt.`,
      type: "fact_claim",
      claim: "Das Verfahren wurde 2019 eingeführt.",
      checkable: true,
      ref_period: "2019",
      search_query: `${NO_SOURCE} Verfahren`,
      opinion_kind: null,
      rationale: "Datum",
    },
  ],
};
/** A text containing this marker gets the same claim worded differently, so the claim cache does not answer it. */
const FLAKY = "FLAKY-SUCHE";
const flakySegment = {
  language: "de",
  statements: [
    {
      quote: CLAIM,
      type: "fact_claim",
      claim: "Die Arbeitslosenquote in Deutschland betrug im Jahr 2023 genau 5,7 Prozent.",
      checkable: true,
      ref_period: "2023",
      search_query: "Arbeitslosenquote Deutschland 2023 flaky",
      opinion_kind: null,
      rationale: "Zahl",
    },
  ],
};
const ABOUT_PAGE =
  "Über uns. Die Beispiel-Nachrichten GmbH gehört zu 100 Prozent der Stiftung Beispiel. Korrekturen werden unter jedem Artikel veröffentlicht und geprüft.";
answers["assess"] = {
  neutrality: "News and commentary are labelled.",
  track_record: "Corrections are published under each article.",
  transparency: "Owned by a foundation.",
  nature: "secondary",
  evidence: [
    {
      about: "transparency",
      quote: "gehört zu 100 Prozent der Stiftung Beispiel",
      url: "https://news.example/a",
    },
    {
      about: "track_record",
      quote: "Korrekturen werden unter jedem Artikel veröffentlicht",
      url: "https://news.example/a",
    },
  ],
  proposed_tier: "2",
  proposed_region: "de",
  summary: "A news outlet owned by a foundation.",
};

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

const fakeFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.includes(".example.org/search?")) {
    // SearXNG: a snippet in "content"; flaky.example.org also reports an engine that did not answer.
    const q = new URL(url).searchParams.get("q") ?? "";
    return json({
      results: /site:/.test(q)
        ? [
            {
              url: "https://www.destatis.de/DE/arbeit.html",
              title: "Arbeitsmarkt",
              content: `${PASSAGE} Quelle: Bundesagentur für Arbeit.`,
              publishedDate: "2026-01-10T08:00:00",
            },
          ]
        : [],
      unresponsive_engines: url.includes("flaky.") ? [["google", "CAPTCHA"]] : [],
    });
  }
  if (url.includes("api.search.brave.com")) {
    // Brave: a description instead of page text, and the site: terms inside the query.
    const sent = JSON.parse(String(init?.body ?? "{}")) as { q?: string };
    if (!/site:/.test(sent.q ?? "")) return json({ web: { results: [] } });
    return json({
      web: {
        results: [
          {
            url: "https://www.destatis.de/DE/arbeit.html",
            title: "Arbeitsmarkt",
            description: `${PASSAGE} Quelle: Bundesagentur für Arbeit.`,
            page_age: "2026-01-10T08:00:00",
          },
        ],
      },
    });
  }
  if (url.includes("tavily")) {
    const sent = JSON.parse(String(init?.body ?? "{}")) as {
      query?: string;
      include_domains?: unknown;
    };
    if ((sent.query ?? "").includes(NO_SOURCE))
      return json({
        results: sent.include_domains
          ? []
          : [{ url: "https://news.example/a?utm=x", title: "Beispiel-Nachrichten", content: "x" }],
        usage: { credits: 1 },
      });
    return json({
      results: [
        {
          url: "https://www.destatis.de/DE/arbeit.html",
          title: "Arbeitsmarkt",
          content: `${PASSAGE} Quelle: Bundesagentur für Arbeit.`,
          published_date: "2026-01-10",
        },
      ],
      usage: { credits: 1 },
    });
  }
  const body = JSON.parse(String(init?.body ?? "{}")) as {
    messages?: unknown;
    response_format?: { json_schema?: { name?: string } };
  };
  const name = body.response_format?.json_schema?.name ?? "";
  const marked = JSON.stringify(body).includes(NO_SOURCE);
  const flaky = JSON.stringify(body).includes(FLAKY);
  const answer =
    name === "segment" && flaky
      ? flakySegment
      : name === "segment" && marked
        ? noSourceSegment
        : name === "query" && marked
          ? { query: `${NO_SOURCE} Alternative` }
          : (answers[name] ?? { ok: true });
  return json({
    choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: "stop" }],
    usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.0002 },
  });
};

const ADMIN_TOKEN = "e2e-admin-token-0123456789";
const api = createApp(parseEnv({ RATE_LIMIT_PER_MIN: "0", SUGGEST_SOURCES: "true", ADMIN_TOKEN }), {
  policy,
  fetch: fakeFetch,
  // Present so SearXNG counts as available; the fake network answers for it (fetch above wins).
  searxngFetch: fakeFetch as never,
  safeFetch: async () =>
    new Response(`<html><body><p>${ABOUT_PAGE}</p></body></html>`, {
      headers: { "content-type": "text/html" },
    }),
  socketAddress: (c) => getConnInfo(c).remote.address,
});
const root = new Hono();
root.route("/", api);
// A page for the browser-extension test: an article with navigation, an ad and a footer around it.
root.get("/fixture/article", (c) =>
  c.html(`<!doctype html><html lang="de"><head><title>Arbeitsmarkt: Zahlen und Streit</title></head><body>
<nav><a href="/">Startseite</a> <a href="/news">Nachrichten</a> <a href="/login">Anmelden</a></nav>
<article><h1>Arbeitsmarkt: Zahlen und Streit</h1>
<p>${CLAIM} ${OPINION}</p>
<p>Die Zahlen stammen aus der Statistik der Bundesagentur für Arbeit und werden jedes Jahr im Januar veröffentlicht. Fachleute weisen darauf hin, dass sich die Quote je nach Definition unterscheidet.</p>
<p>Gewerkschaften und Arbeitgeberverbände bewerten die Entwicklung seit Jahren sehr unterschiedlich, und auch in der Politik gehen die Einschätzungen weit auseinander, wie die Debatte im Bundestag zeigte.</p>
</article><aside>Anzeige: Jetzt Kredit sichern!</aside><footer>Impressum Datenschutz Cookie-Einstellungen</footer></body></html>`),
);
// A page longer than the extension's text limit, to see the "only the first part was checked" note.
root.get("/fixture/long", (c) =>
  c.html(`<!doctype html><html lang="de"><head><title>Langer Bericht</title></head><body>
<article><h1>Langer Bericht</h1><p>${CLAIM} ${OPINION}</p>${Array.from(
    { length: 60 },
    (_, i) =>
      `<p>Absatz ${i + 1}: Die Zahlen werden jedes Jahr veröffentlicht und von Fachleuten unterschiedlich bewertet, weil sich Definitionen und Erhebungsmethoden von Land zu Land und von Jahr zu Jahr unterscheiden können.</p>`,
  ).join("")}</article></body></html>`),
);
root.route("/", staticRoute(new URL("../../web/dist", import.meta.url).pathname));

const port = Number(process.env["PORT"] ?? 8799);
serve({ fetch: root.fetch, port, hostname: "127.0.0.1" }, (i) =>
  console.log(`e2e server on http://127.0.0.1:${i.port}`),
);
