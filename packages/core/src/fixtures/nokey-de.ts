import type { Result } from "../schema.js";
import { FIXTURE_META, at, factfulness, opinionShare } from "./helpers.js";

// Sample of a run without a search key: nothing can be verified.
const text =
  "Die Wohnungspreise in Beispielburg sind letztes Jahr stark gestiegen. Das ist eine Katastrophe für junge Familien. Die Stadt sollte endlich mehr bauen.";

const claims: Result["claims"] = [
  {
    id: "c1",
    text: "Die Wohnungspreise in Beispielburg sind im Jahr 2025 stark gestiegen.",
    span: at(text, "Die Wohnungspreise in Beispielburg sind letztes Jahr stark gestiegen."),
    verdict: "unverifiable",
    confidence: "low",
    explanation:
      "Ohne Such-Schlüssel wurde keine Quelle abgerufen. Trage einen Such-Schlüssel ein, um die Aussage zu prüfen.",
    sources: [],
  },
];

const opinions: Result["opinions"] = [
  {
    id: "o1",
    text: "Das ist eine Katastrophe für junge Familien.",
    span: at(text, "Das ist eine Katastrophe für junge Familien."),
    kind: "value_judgment",
    underlyingAssumption: "Steigende Preise treffen junge Familien härter als andere Gruppen.",
    howToWeigh: [
      "Wie stark sind Einkommen und Mieten tatsächlich gestiegen, getrennt nach Gruppen?",
    ],
    howToCriticise: [
      "„Katastrophe“ ist eine starke Wertung; Eigentümer profitieren von steigenden Preisen.",
    ],
    questionsToAsk: ["Welche Gruppe ist gemeint, und im Vergleich zu wem?"],
  },
  {
    id: "o2",
    text: "Die Stadt sollte endlich mehr bauen.",
    span: at(text, "Die Stadt sollte endlich mehr bauen."),
    kind: "recommendation",
    underlyingAssumption: "Mehr Angebot senkt die Preise spürbar.",
    howToWeigh: ["Welche Rolle spielen Flächen, Kosten und Zinsen gegenüber dem Willen der Stadt?"],
    howToCriticise: ["Neubau wirkt langsam und löst nicht jedes Preisproblem."],
    questionsToAsk: ["Was genau soll gebaut werden, und von wem finanziert?"],
  },
];

export const noKeyDe: Result = {
  language: "de",
  text,
  claims,
  opinions,
  grades: {
    factfulness: factfulness(
      claims.map((c) => c.verdict),
      "de",
    ),
    neutrality: {
      score: null,
      basedOn: 0,
      why: "Zu kurzer Text für eine Bewertung der Neutralität.",
    },
    opinionShare: opinionShare(
      text,
      opinions.map((o) => o.span),
      3,
      2,
      "de",
    ),
  },
  summary:
    "Der Text enthält eine Tatsachenaussage und zwei Meinungen. Die Aussage konnte nicht geprüft werden.",
  limitations: [
    "Kein Such-Schlüssel hinterlegt: Aussagen können nur als „nicht prüfbar“ eingestuft werden.",
    "Beispieldaten: Alle Orte und Aussagen sind erfunden.",
  ],
  meta: FIXTURE_META,
};
