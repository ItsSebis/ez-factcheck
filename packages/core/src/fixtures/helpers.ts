import type { Grade, Language, Result, Verdict } from "../schema.js";

/** Span of the first occurrence of `snippet` in `text`. Throws if absent, so fixtures cannot drift. */
export function at(text: string, snippet: string): [number, number] {
  const start = text.indexOf(snippet);
  if (start < 0) throw new Error(`Snippet not found in fixture text: ${snippet}`);
  return [start, start + snippet.length];
}

// Illustrative weights for fixtures only. The real, tested weights arrive with the scoring code in M2.
const WEIGHT: Record<Verdict, number> = {
  true: 1,
  misleading: 0.5,
  unverifiable: 0.4,
  vague_guess: 0.4,
  false: 0,
};

export function factfulness(verdicts: Verdict[], lang: Language): Grade {
  const n = verdicts.length;
  if (n < 3) {
    return {
      score: null,
      basedOn: n,
      why:
        lang === "de"
          ? `Nur ${n} prüfbare Aussage(n): zu wenig für eine Note.`
          : `Only ${n} checkable claim(s): too little to grade.`,
    };
  }
  const sum = verdicts.reduce((acc, v) => acc + WEIGHT[v], 0);
  const score = Math.round((sum / n) * 100);
  const parts = verdicts.map((v) => `${WEIGHT[v]}`).join(" + ");
  return {
    score,
    basedOn: n,
    why:
      lang === "de"
        ? `Gewichte je Aussage (wahr 1, irreführend 0,5, nicht prüfbar/vage 0,4, falsch 0): (${parts}) ÷ ${n} = ${score} %.`
        : `Weight per claim (true 1, misleading 0.5, unverifiable/vague 0.4, false 0): (${parts}) ÷ ${n} = ${score}%.`,
  };
}

export function opinionShare(
  text: string,
  opinionSpans: [number, number][],
  statementCount: number,
  opinionCount: number,
  lang: Language,
): Grade {
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  const opWords = opinionSpans.reduce((a, [s, e]) => a + words(text.slice(s, e)), 0);
  const byWords = Math.round((opWords / words(text)) * 100);
  return {
    score: byWords,
    basedOn: statementCount,
    why:
      lang === "de"
        ? `${opinionCount} von ${statementCount} Aussagen sind Meinungen oder Prognosen; ${byWords} % der Wörter. Beschreibend, nicht gut oder schlecht.`
        : `${opinionCount} of ${statementCount} statements are opinions or predictions; ${byWords}% of the words. Descriptive, not good or bad.`,
  };
}

export const FIXTURE_META: Result["meta"] = {
  createdAt: "2026-12-02T12:00:00Z",
  providerId: "fixture",
  modelVersions: { extract: "sample", verify: "sample", judge: "sample" },
  sourcePolicyVersion: "sample-0",
};
