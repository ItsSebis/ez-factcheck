import type { Grade, Language, Verdict } from "./schema.js";

/**
 * Grades. Factfulness and opinion share are computed in code; neutrality is judged by an
 * LLM but constrained here (no quoted phrases, no penalty). There is deliberately no
 * combined "truth score".
 */

export type ScoringConfig = {
  /** Credit per claim, 0..1. `false` weighs heaviest (0), `true` is 1. */
  weights: Record<Verdict, number>;
  /** Below this many checkable claims, factfulness is not graded. */
  minClaimsToGrade: number;
  /**
   * Below this many claims with a decisive verdict (true, false, misleading), factfulness is not
   * graded either: a text whose claims all ended "unverifiable" was not really checked, and a
   * low grade would read as "bad" instead of "not checked".
   */
  minDecidedToGrade: number;
};

export const DEFAULT_SCORING: ScoringConfig = {
  weights: { true: 1, misleading: 0.5, unverifiable: 0.4, vague_guess: 0.4, false: 0 },
  minClaimsToGrade: 3,
  minDecidedToGrade: 2,
};

const VERDICT_LABEL: Record<Language, Record<Verdict, string>> = {
  de: {
    true: "wahr",
    misleading: "irreführend",
    unverifiable: "nicht prüfbar",
    vague_guess: "vage",
    false: "falsch",
  },
  en: {
    true: "true",
    misleading: "misleading",
    unverifiable: "unverifiable",
    vague_guess: "vague",
    false: "false",
  },
};

const fmt = (n: number, lang: Language) => String(n).replace(".", lang === "de" ? "," : ".");

export function validateScoringConfig(config: ScoringConfig): void {
  const w = config.weights;
  for (const [v, x] of Object.entries(w))
    if (!(x >= 0 && x <= 1)) throw new Error(`weight for ${v} must be between 0 and 1`);
  if (w.false !== Math.min(...Object.values(w)))
    throw new Error("false must have the lowest weight");
  if (w.true !== Math.max(...Object.values(w)))
    throw new Error("true must have the highest weight");
  if (!(w.false < w.misleading && w.misleading < w.true))
    throw new Error("misleading must lie strictly between false and true");
  if (!Number.isInteger(config.minClaimsToGrade) || config.minClaimsToGrade < 1)
    throw new Error("minClaimsToGrade must be a positive integer");
  if (!Number.isInteger(config.minDecidedToGrade) || config.minDecidedToGrade < 0)
    throw new Error("minDecidedToGrade must be a non-negative integer");
}

/** Weighted share of credit over all claims, 0..100, with the maths spelled out in `why`. */
export function factfulnessGrade(
  verdicts: readonly Verdict[],
  lang: Language,
  config: ScoringConfig = DEFAULT_SCORING,
  /** Claims that were never checked (no search key, limit reached, provider stopped): left out of the maths. */
  notChecked = 0,
): Grade {
  const n = verdicts.length;
  const skipped =
    notChecked > 0
      ? { de: ` ${notChecked} nicht geprüft.`, en: ` ${notChecked} not checked.` }
      : { de: "", en: "" };
  if (n < config.minClaimsToGrade) {
    return {
      score: null,
      basedOn: n,
      why:
        lang === "de"
          ? `Nur ${n} geprüfte Aussage(n): zu wenig für eine Note.${skipped.de}`
          : `Only ${n} checked claim(s): too little to grade.${skipped.en}`,
    };
  }
  const decided = verdicts.filter(
    (v) => v === "true" || v === "false" || v === "misleading",
  ).length;
  if (decided < config.minDecidedToGrade) {
    return {
      score: null,
      basedOn: n,
      why:
        lang === "de"
          ? `Nur ${decided} von ${n} Aussagen konnten mit Quellen entschieden werden: zu wenig für eine Note.${skipped.de}`
          : `Only ${decided} of ${n} claims could be decided with sources: too little to grade.${skipped.en}`,
    };
  }
  const w = config.weights;
  const sum = verdicts.reduce((acc, v) => acc + w[v], 0);
  const score = Math.round((sum / n) * 100);
  const parts = verdicts.map((v) => fmt(w[v], lang)).join(" + ");
  const legend = (["true", "misleading", "unverifiable", "vague_guess", "false"] as const)
    .filter((v) => v !== "vague_guess" || w.vague_guess !== w.unverifiable)
    .map((v) =>
      v === "unverifiable" && w.vague_guess === w.unverifiable
        ? `${VERDICT_LABEL[lang].unverifiable}/${VERDICT_LABEL[lang].vague_guess} ${fmt(w[v], lang)}`
        : `${VERDICT_LABEL[lang][v]} ${fmt(w[v], lang)}`,
    )
    .join(", ");
  return {
    score,
    basedOn: n,
    why:
      lang === "de"
        ? `Gewichte je Aussage (${legend}): (${parts}) ÷ ${n} = ${score} %.`
        : `Weight per claim (${legend}): (${parts}) ÷ ${n} = ${score}%.`,
  };
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * Share of the text that is opinion or prediction. Descriptive, not good or bad.
 * Score is the share of words; the count share is shown in `why`.
 */
export function opinionShareGrade(
  input: {
    text: string;
    opinionSpans: readonly (readonly [number, number])[];
    claimCount: number;
    opinionCount: number;
  },
  lang: Language,
): Grade {
  const statements = input.claimCount + input.opinionCount;
  const totalWords = countWords(input.text);
  if (statements === 0 || totalWords === 0) {
    return {
      score: null,
      basedOn: statements,
      why: lang === "de" ? "Keine Aussagen gefunden." : "No statements found.",
    };
  }
  const opinionWords = input.opinionSpans.reduce(
    (acc, [s, e]) => acc + countWords(input.text.slice(s, e)),
    0,
  );
  const byWords = Math.min(100, Math.round((opinionWords / totalWords) * 100));
  const byCount = Math.round((input.opinionCount / statements) * 100);
  return {
    score: byWords,
    basedOn: statements,
    why:
      lang === "de"
        ? `${input.opinionCount} von ${statements} Aussagen (${byCount} %) sind Meinungen oder Prognosen; ${byWords} % der Wörter. Beschreibend, nicht gut oder schlecht.`
        : `${input.opinionCount} of ${statements} statements (${byCount}%) are opinions or predictions; ${byWords}% of the words. Descriptive, not good or bad.`,
  };
}

/**
 * Neutrality is judged by the model against `prompts/neutrality.md`, but the model must
 * quote the concrete phrases behind its score. No phrases means no penalty.
 */
export function neutralityGrade(
  judged: { score: number; phrases: readonly string[] },
  lang: Language,
): Grade {
  const phrases = judged.phrases.map((p) => p.trim()).filter(Boolean);
  if (phrases.length === 0) {
    return {
      score: 100,
      why:
        lang === "de"
          ? "Keine konkreten Formulierungen gefunden, die die Neutralität mindern."
          : "No concrete phrases found that reduce neutrality.",
    };
  }
  const score = Math.max(0, Math.min(100, Math.round(judged.score)));
  const quoted = phrases.map((p) => `„${p}“`).join(", ");
  return {
    score,
    why:
      lang === "de"
        ? `Bewertet anhand dieser Formulierungen: ${quoted}.`
        : `Judged on these phrases: ${phrases.map((p) => `"${p}"`).join(", ")}.`,
  };
}
