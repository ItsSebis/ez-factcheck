import type { Result } from "../schema.js";
import { FIXTURE_META, at, factfulness, opinionShare } from "./helpers.js";

// All products, institutions and numbers are invented sample data.
const text =
  "Brightleaf tea cuts the length of a cold in half, according to studies. Brightleaf is sold in over 40 countries. Doctors don't want you to know about this. A 2021 trial of 120 adults found colds lasted about half a day less on average. It is the best tea you can buy. Everyone should drink it every day. Nobody will catch a cold this winter if they do.";

const claims: Result["claims"] = [
  {
    id: "c1",
    text: "Studies show that drinking Brightleaf tea cuts the duration of a cold in half.",
    span: at(text, "Brightleaf tea cuts the length of a cold in half, according to studies."),
    verdict: "false",
    confidence: "high",
    explanation:
      "The claim is contradicted by the only controlled trial found: colds were about half a day shorter, not half as long.",
    sources: [
      {
        title: "Herbal tea and common cold duration: a randomised trial",
        publisher: "Sample Journal of Respiratory Medicine",
        url: "https://journal.example/brightleaf-trial",
        date: "2021-11-03",
        tier: 1,
        stance: "contradicts",
        passage:
          "Median symptom duration was 6.5 days in the tea group and 7.0 days in the control group.",
      },
    ],
  },
  {
    id: "c2",
    text: "Brightleaf tea is sold in more than 40 countries.",
    span: at(text, "Brightleaf is sold in over 40 countries."),
    verdict: "unverifiable",
    confidence: "low",
    explanation:
      "Only the manufacturer's own site mentions this, and company pages are not on the trusted source list.",
    sources: [],
  },
  {
    id: "c3",
    text: "Doctors are withholding information about Brightleaf tea.",
    span: at(text, "Doctors don't want you to know about this."),
    verdict: "vague_guess",
    confidence: "low",
    explanation: "No doctors, motive or information are named, so this cannot be checked.",
    sources: [],
  },
  {
    id: "c4",
    text: "A 2021 trial with 120 adults found colds lasted about half a day less on average with Brightleaf tea.",
    span: at(
      text,
      "A 2021 trial of 120 adults found colds lasted about half a day less on average.",
    ),
    verdict: "misleading",
    confidence: "medium",
    explanation:
      "The trial exists and the figure is right, but the difference was not statistically significant, which the post leaves out.",
    sources: [
      {
        title: "Herbal tea and common cold duration: a randomised trial",
        publisher: "Sample Journal of Respiratory Medicine",
        url: "https://journal.example/brightleaf-trial",
        date: "2021-11-03",
        tier: 1,
        stance: "mixed",
        passage: "The difference of 0.5 days was not statistically significant (p = 0.21).",
      },
    ],
  },
  {
    id: "c5",
    text: "Nobody who drinks Brightleaf tea daily will catch a cold this winter.",
    span: at(text, "Nobody will catch a cold this winter if they do."),
    verdict: "false",
    confidence: "high",
    explanation: "The trial reports colds in the tea group as well, so the claim is contradicted.",
    sources: [
      {
        title: "Herbal tea and common cold duration: a randomised trial",
        publisher: "Sample Journal of Respiratory Medicine",
        url: "https://journal.example/brightleaf-trial",
        date: "2021-11-03",
        tier: 1,
        stance: "contradicts",
        passage: "Participants in the tea group reported 61 cold episodes during follow-up.",
      },
    ],
  },
];

const opinions: Result["opinions"] = [
  {
    id: "o1",
    text: "It is the best tea you can buy.",
    span: at(text, "It is the best tea you can buy."),
    kind: "value_judgment",
    underlyingAssumption: "“Best” is about health effect rather than taste or price.",
    howToWeigh: ["Taste is personal; health effects can be tested. Which one is meant?"],
    howToCriticise: ["A superlative with no comparison is hard to defend or refute."],
    questionsToAsk: ["Best by what measure, and compared with which teas?"],
  },
  {
    id: "o2",
    text: "Everyone should drink it every day.",
    span: at(text, "Everyone should drink it every day."),
    kind: "recommendation",
    underlyingAssumption: "The benefits apply to everyone and outweigh any downsides.",
    howToWeigh: ["Are there groups for whom daily intake is unsuitable (pregnancy, medication)?"],
    howToCriticise: [
      "A blanket recommendation ignores individual differences and the small trial effect.",
    ],
    questionsToAsk: ["Who gains most, and who might not?"],
  },
];

const verdicts = claims.map((c) => c.verdict);

export const teaEn: Result = {
  language: "en",
  text,
  claims,
  opinions,
  grades: {
    factfulness: factfulness(verdicts, "en"),
    neutrality: {
      score: 22,
      basedOn: 3,
      why: "Loaded phrases: “Doctors don't want you to know”, “Nobody will catch a cold”, “best tea you can buy”. Only one side is shown and the trial's weak result is left out.",
    },
    opinionShare: opinionShare(
      text,
      opinions.map((o) => o.span),
      7,
      2,
      "en",
    ),
  },
  summary:
    "The post makes five checkable claims: two are false, one is misleading, and two cannot be checked. The health benefit is strongly overstated compared with the one trial found.",
  limitations: ["Sample data: all products, sources and numbers are invented."],
  meta: FIXTURE_META,
};
