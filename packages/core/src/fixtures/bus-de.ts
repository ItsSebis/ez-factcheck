import type { Result } from "../schema.js";
import { FIXTURE_META, at, factfulness, opinionShare } from "./helpers.js";

// All places, institutions and numbers are invented sample data.
const text =
  "Die Stadt Musterstadt hat die Buspreise 2023 um 40 Prozent erhöht. Der Stadtrat hat die Erhöhung im Dezember 2022 beschlossen. Seitdem fahren 30 Prozent weniger Menschen Bus. Musterstadt gibt mehr Geld für Parkplätze aus als für Busse. Viele Leute sagen, dass es bald noch schlimmer wird. Der Stadtrat hat das Ticketsystem komplett ruiniert. Man sollte die Preiserhöhung sofort zurücknehmen. Nächstes Jahr wird ein Ticket doppelt so teuer sein.";

const claims: Result["claims"] = [
  {
    id: "c1",
    text: "Die Stadt Musterstadt hat die Einzelfahrpreise im Busverkehr im Jahr 2023 um 40 Prozent erhöht.",
    span: at(text, "Die Stadt Musterstadt hat die Buspreise 2023 um 40 Prozent erhöht."),
    verdict: "false",
    confidence: "high",
    explanation:
      "Die Aussage wird von der amtlichen Preisstatistik widerlegt: Die Einzelfahrpreise stiegen 2023 um 12 Prozent.",
    sources: [
      {
        title: "Preisindex Nahverkehr 2023",
        publisher: "Statistisches Amt Musterstadt (Beispiel)",
        url: "https://statistik.musterstadt.example/preisindex-2023",
        date: "2024-02-10",
        tier: 1,
        stance: "contradicts",
        passage:
          "Die Einzelfahrpreise im Busverkehr stiegen im Jahresdurchschnitt 2023 um 12,0 Prozent.",
      },
    ],
  },
  {
    id: "c2",
    text: "Der Stadtrat von Musterstadt hat die Erhöhung der Buspreise im Dezember 2022 beschlossen.",
    span: at(text, "Der Stadtrat hat die Erhöhung im Dezember 2022 beschlossen."),
    verdict: "true",
    confidence: "high",
    explanation:
      "Zwei unabhängige Faktenchecker und Nachrichtenquellen bestätigen den Beschluss im Dezember 2022.",
    sources: [
      {
        title: "Stadtrat beschließt neue Tarife",
        publisher: "Musterstadt Nachrichtendienst (Beispiel)",
        url: "https://nachrichten.example/stadtrat-tarife",
        date: "2022-12-15",
        tier: 2,
        stance: "supports",
        passage:
          "Der Stadtrat hat am Donnerstag die neuen Bustarife mit 31 zu 12 Stimmen beschlossen.",
      },
      {
        title: "Faktencheck: Wer hat die Tarife beschlossen?",
        publisher: "Faktencheck Beispiel (IFCN, Beispiel)",
        url: "https://faktencheck.example/tarife-beschluss",
        date: "2023-01-20",
        tier: 2,
        stance: "supports",
        passage: "Der Beschluss fiel im Dezember 2022 im Stadtrat, nicht im Verkehrsausschuss.",
      },
    ],
  },
  {
    id: "c3",
    text: "Die Zahl der Busfahrgäste in Musterstadt ist seit der Preiserhöhung um 30 Prozent gesunken.",
    span: at(text, "Seitdem fahren 30 Prozent weniger Menschen Bus."),
    verdict: "misleading",
    confidence: "medium",
    explanation:
      "Der Rückgang von 30 Prozent bezieht sich auf das Rekordjahr 2019. Gegenüber 2022 sank die Zahl um 4 Prozent; der Großteil des Rückgangs liegt vor der Preiserhöhung.",
    sources: [
      {
        title: "Fahrgastzahlen 2019 bis 2024",
        publisher: "Statistisches Amt Musterstadt (Beispiel)",
        url: "https://statistik.musterstadt.example/fahrgaeste",
        date: "2025-03-01",
        tier: 1,
        stance: "mixed",
        passage:
          "Gegenüber 2019 lag die Zahl der Fahrgäste 2024 um 30 Prozent niedriger, gegenüber 2022 um 4 Prozent.",
      },
    ],
  },
  {
    id: "c4",
    text: "Musterstadt gibt mehr Geld für Parkplätze aus als für den Busverkehr.",
    span: at(text, "Musterstadt gibt mehr Geld für Parkplätze aus als für Busse."),
    verdict: "unverifiable",
    confidence: "low",
    explanation:
      "Es wurde keine Quelle aus der Liste vertrauenswürdiger Quellen gefunden, die beide Ausgaben vergleicht.",
    sources: [],
  },
  {
    id: "c5",
    text: "Es wird behauptet, dass sich die Lage im Busverkehr bald verschlechtert.",
    span: at(text, "Viele Leute sagen, dass es bald noch schlimmer wird."),
    verdict: "vague_guess",
    confidence: "low",
    explanation: "Die Aussage nennt weder Zeitraum noch Maßstab und lässt sich nicht prüfen.",
    sources: [],
  },
];

const opinions: Result["opinions"] = [
  {
    id: "o1",
    text: "Der Stadtrat hat das Ticketsystem komplett ruiniert.",
    span: at(text, "Der Stadtrat hat das Ticketsystem komplett ruiniert."),
    kind: "value_judgment",
    underlyingAssumption:
      "Ein gutes Ticketsystem bemisst sich vor allem an niedrigen Preisen und hoher Nutzung.",
    howToWeigh: [
      "Welche Kriterien zählen: Preis, Fahrgastzahlen, Finanzierung des Betriebs, Verlässlichkeit?",
      "„Komplett ruiniert“ ist eine Wertung; Zahlen aus Aussage 1 und 3 sprechen eher für eine moderate Erhöhung.",
    ],
    howToCriticise: [
      "Die Wortwahl ist absolut („komplett“) und lässt keine Abstufung zu.",
      "Gegenposition: Höhere Preise können Linien und Takt finanzieren.",
    ],
    questionsToAsk: ["Woran würde man ein „funktionierendes“ Ticketsystem erkennen?"],
  },
  {
    id: "o2",
    text: "Man sollte die Preiserhöhung sofort zurücknehmen.",
    span: at(text, "Man sollte die Preiserhöhung sofort zurücknehmen."),
    kind: "recommendation",
    underlyingAssumption: "Niedrige Preise haben Vorrang vor den zusätzlichen Einnahmen.",
    howToWeigh: ["Was würde eine Rücknahme kosten und wer würde es bezahlen?"],
    howToCriticise: ["Gegenposition: Ohne die Einnahmen müssten Leistungen gekürzt werden."],
    questionsToAsk: ["Welche Alternative zur Finanzierung wird vorgeschlagen?"],
  },
  {
    id: "o3",
    text: "Nächstes Jahr wird ein Ticket doppelt so teuer sein.",
    span: at(text, "Nächstes Jahr wird ein Ticket doppelt so teuer sein."),
    kind: "prediction",
    underlyingAssumption: "Die Preise steigen weiter im selben Tempo oder schneller.",
    howToWeigh: ["Gibt es einen Ratsbeschluss oder Tarifplan, der das vorsieht?"],
    howToCriticise: [
      "Prognosen ohne Quelle sind Spekulation; die letzte Erhöhung lag bei 12 Prozent.",
    ],
    questionsToAsk: ["Worauf stützt sich die Prognose?"],
  },
];

const verdicts = claims.map((c) => c.verdict);

export const busDe: Result = {
  language: "de",
  text,
  claims,
  opinions,
  grades: {
    factfulness: factfulness(verdicts, "de"),
    neutrality: {
      score: 38,
      basedOn: 3,
      why: "Wertende Wörter: „komplett ruiniert“, „sofort“. Kein Gegenstandpunkt (zum Beispiel Finanzierung des Betriebs) wird erwähnt. Die Zahl 30 Prozent wird ohne Bezugsjahr genannt.",
    },
    opinionShare: opinionShare(
      text,
      opinions.map((o) => o.span),
      8,
      3,
      "de",
    ),
  },
  summary:
    "Der Text enthält fünf prüfbare Aussagen: eine ist falsch, eine irreführend, eine stimmt, zwei lassen sich nicht prüfen. Dazu kommen drei Meinungen oder Prognosen. Die Preiserhöhung wird deutlich überzeichnet.",
  limitations: [
    "Eine Aussage konnte nicht mit vertrauenswürdigen Quellen geprüft werden.",
    "Beispieldaten: Alle Orte, Quellen und Zahlen sind erfunden.",
  ],
  meta: FIXTURE_META,
};
