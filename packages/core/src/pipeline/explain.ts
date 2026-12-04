import type { Decision, ExplanationKey } from "../decide.js";
import type { Language, SourceNote } from "../schema.js";

/**
 * Explanations, summaries and limitations come from templates, not from the LLM: the wording
 * stays calibrated ("contradicted by X", never "X is lying") and cannot be talked into
 * anything by the input. Add a language by adding an entry to each table.
 */

/** Keys the decision table does not know: they come from the pipeline around it. */
export type PipelineNote =
  | "unverifiable_no_search_key"
  | "unverifiable_judge_rejected"
  | "unverifiable_budget"
  | "unverifiable_error"
  | "unverifiable_stopped";
export type ClaimNote = ExplanationKey | PipelineNote;

type Params = { sources: string; context: string };

const EXPLANATIONS: Record<Language, Record<ClaimNote, (p: Params) => string>> = {
  en: {
    true_tier1: (p) => `Supported by ${p.sources}.`,
    true_tier2: (p) => `Supported by independent fact-checking or wire sources: ${p.sources}.`,
    false_tier1: (p) => `Contradicted by ${p.sources}.`,
    false_tier2: (p) => `Contradicted by independent fact-checking or wire sources: ${p.sources}.`,
    misleading_tier1: (p) =>
      `Literally or partly accurate, but context is missing (${p.sources}): ${p.context}`,
    misleading_tier2: (p) =>
      `Literally or partly accurate, but context is missing (${p.sources}): ${p.context}`,
    vague_guess: () => "Too vague to check against evidence.",
    unverifiable_no_evidence: () =>
      "No source on the reviewed list was found that confirms or contradicts this.",
    unverifiable_only_tier3: () =>
      "Only background sources were found. They cannot decide a claim on their own.",
    unverifiable_conflict_tier1: () => "Reliable primary sources disagree with each other.",
    unverifiable_conflict_tier2: () => "Fact-checking and wire sources disagree with each other.",
    unverifiable_single_tier2: () =>
      "Only one fact-checking or wire source was found; two independent ones are needed for a verdict.",
    unverifiable_missing_context: () =>
      "Sources suggest missing context, but none named it clearly enough to rely on.",
    unverifiable_no_search_key: () =>
      "Not checked: add a search key in the settings to verify claims.",
    unverifiable_judge_rejected: () =>
      "A second review found that the sources do not clearly support a verdict.",
    unverifiable_budget: () => "Not checked: the limit for this check was reached.",
    unverifiable_error: () => "Not checked because of a technical problem.",
    unverifiable_stopped: () =>
      "Not checked: the check stopped early because a provider refused further requests.",
  },
  de: {
    true_tier1: (p) => `Bestätigt durch ${p.sources}.`,
    true_tier2: (p) => `Von unabhängigen Faktencheck- oder Agenturquellen bestätigt: ${p.sources}.`,
    false_tier1: (p) => `Widerspricht den Angaben von ${p.sources}.`,
    false_tier2: (p) => `Widerspricht unabhängigen Faktencheck- oder Agenturquellen: ${p.sources}.`,
    misleading_tier1: (p) =>
      `Wörtlich oder teilweise zutreffend, aber es fehlt Kontext (${p.sources}): ${p.context}`,
    misleading_tier2: (p) =>
      `Wörtlich oder teilweise zutreffend, aber es fehlt Kontext (${p.sources}): ${p.context}`,
    vague_guess: () => "Zu vage, um sie anhand von Belegen zu prüfen.",
    unverifiable_no_evidence: () =>
      "Es wurde keine Quelle der geprüften Liste gefunden, die das bestätigt oder widerlegt.",
    unverifiable_only_tier3: () =>
      "Es wurden nur Hintergrundquellen gefunden. Sie können allein nichts entscheiden.",
    unverifiable_conflict_tier1: () => "Verlässliche Primärquellen widersprechen sich.",
    unverifiable_conflict_tier2: () => "Faktencheck- und Agenturquellen widersprechen sich.",
    unverifiable_single_tier2: () =>
      "Es wurde nur eine Faktencheck- oder Agenturquelle gefunden; für ein Urteil braucht es zwei unabhängige.",
    unverifiable_missing_context: () =>
      "Quellen deuten auf fehlenden Kontext hin, nennen ihn aber nicht klar genug.",
    unverifiable_no_search_key: () =>
      "Nicht geprüft: Für die Prüfung von Aussagen fehlt ein Such-Schlüssel in den Einstellungen.",
    unverifiable_judge_rejected: () =>
      "Eine zweite Prüfung ergab, dass die Quellen kein Urteil klar stützen.",
    unverifiable_budget: () => "Nicht geprüft: Das Limit für diese Prüfung war erreicht.",
    unverifiable_error: () => "Wegen eines technischen Problems nicht geprüft.",
    unverifiable_stopped: () =>
      "Nicht geprüft: Die Prüfung wurde vorzeitig beendet, weil ein Anbieter weitere Anfragen abgelehnt hat.",
  },
};

const OUTDATED: Record<Language, string> = {
  en: " The sources are more than two years old.",
  de: " Die Quellen sind älter als zwei Jahre.",
};

export function explainClaim(
  note: ClaimNote,
  lang: Language,
  detail: { sources?: readonly string[]; missingContext?: string; outdated?: boolean } = {},
): string {
  const unique = [...new Set(detail.sources ?? [])];
  const text = EXPLANATIONS[lang][note]({
    sources: unique.join(", "),
    context: detail.missingContext ?? "",
  });
  return detail.outdated ? text + OUTDATED[lang] : text;
}

/** Re-export so callers can type the decision's explanation key. */
export type { Decision };

// ------------------------------------------------------------------ summary and limitations

export type Counts = {
  claims: number;
  true: number;
  false: number;
  misleading: number;
  unchecked: number;
  opinions: number;
};

export function summarize(c: Counts, lang: Language): string {
  if (c.claims === 0 && c.opinions === 0)
    return lang === "de" ? "Es wurden keine Aussagen gefunden." : "No statements were found.";
  const one = c.claims === 1;
  const oneOp = c.opinions === 1;
  if (lang === "de")
    return (
      `Der Text enthält ${c.claims} prüfbare ${one ? "Aussage" : "Aussagen"} (${c.true} wahr, ${c.false} falsch, ` +
      `${c.misleading} irreführend, ${c.unchecked} nicht prüfbar oder vage) und ${c.opinions} ${oneOp ? "Meinung oder Prognose" : "Meinungen oder Prognosen"}.`
    );
  return (
    `The text contains ${c.claims} factual ${one ? "claim" : "claims"} (${c.true} true, ${c.false} false, ` +
    `${c.misleading} misleading, ${c.unchecked} unverifiable or vague) and ${c.opinions} ${oneOp ? "opinion or prediction" : "opinions or predictions"}.`
  );
}

/** Limitation lines for how the text was obtained (URL cut short, paywall teaser, blurry screenshot). */
export function sourceLimitations(notes: readonly SourceNote[], lang: Language): string[] {
  const de = lang === "de";
  const out: string[] = [];
  if (notes.includes("truncated"))
    out.push(
      de
        ? "Die Seite oder das Bild war länger als das Limit: Nur der Anfang wurde geprüft."
        : "The page or image was longer than the limit: only the beginning was checked.",
    );
  if (notes.includes("paywall_partial"))
    out.push(
      de
        ? "Die Seite liegt teilweise hinter einer Bezahlschranke: Es wurde wohl nur ein Anriss gelesen."
        : "The page is partly behind a paywall: probably only a teaser was read.",
    );
  if (notes.includes("image_uncertain"))
    out.push(
      de
        ? "Teile des Screenshots waren schwer lesbar: Die Abschrift kann Fehler enthalten."
        : "Parts of the screenshot were hard to read: the transcript may contain mistakes.",
    );
  return out;
}

export type LimitationFacts = {
  noSearch: number;
  budget: number;
  errors: number;
  /** Why those claims failed, e.g. "network (brave) ×2": error kind and provider, never a key. */
  errorCauses?: readonly string[];
  /** Claims not checked because the user's SearXNG instance returned nothing or refused. */
  searxngFailed?: number;
  /** Claims left unchecked because a provider refused (no credit, quota, key) part-way through. */
  stopped: number;
  /** Search engines (behind a SearXNG instance) that did not answer during the check. */
  searchDegraded?: readonly string[];
  stoppedBecause?: "quota_exhausted" | "invalid_key" | "request_limit";
  overCap: number;
  /** Pieces of a long text that could not be read by the model. */
  failedChunks: number;
  unlocated: number;
  /** The first few dropped statements as the model quoted them, so the user can see what is missing. */
  unlocatedQuotes?: readonly string[];
  judgeRejected: number;
  languageUnsupported: boolean;
  noStatements: boolean;
  opinionsFailed: boolean;
  neutralityFailed: boolean;
};

export function limitations(f: LimitationFacts, lang: Language): string[] {
  const de = lang === "de";
  const out: string[] = [];
  if (f.noStatements)
    out.push(
      de ? "Im Text wurden keine Aussagen erkannt." : "No statements were recognised in the text.",
    );
  if (f.languageUnsupported)
    out.push(
      de
        ? "Der Text ist weder Deutsch noch Englisch: Ergebnisse können schlechter ausfallen."
        : "The text is neither German nor English: results may be weaker. The reply is in English.",
    );
  if (f.noSearch > 0)
    out.push(
      de
        ? `${f.noSearch} Aussage(n) nicht geprüft: Es fehlt ein Such-Schlüssel.`
        : `${f.noSearch} claim(s) not checked: no search key was provided.`,
    );
  if (f.budget > 0)
    out.push(
      de
        ? `${f.budget} Aussage(n) nicht geprüft: Das Limit für diese Prüfung war erreicht.`
        : `${f.budget} claim(s) not checked: the limit for this check was reached.`,
    );
  if (f.searxngFailed && f.searxngFailed > 0)
    out.push(
      de
        ? `${f.searxngFailed} Aussage(n) nicht geprüft: Deine SearXNG-Instanz hat nichts geliefert (ihre Suchmaschinen antworten nicht oder sie hat die Anfrage abgelehnt). „Schlüssel testen“ in den Einstellungen zeigt den Grund.`
        : `${f.searxngFailed} claim(s) not checked: your SearXNG instance returned nothing (its search engines did not answer, or it refused the request). "Test key" in Settings shows the reason.`,
    );
  if (f.errors > 0)
    out.push(
      de
        ? `${f.errors} Aussage(n) wegen technischer Probleme nicht geprüft${f.errorCauses?.length ? ` (${f.errorCauses.join(", ")})` : ""}. Eine erneute Prüfung hilft oft.`
        : `${f.errors} claim(s) not checked because of technical problems${f.errorCauses?.length ? ` (${f.errorCauses.join(", ")})` : ""}. Running the check again often helps.`,
    );
  if (f.stopped > 0)
    out.push(
      f.stoppedBecause === "request_limit"
        ? de
          ? `${f.stopped} Aussage(n) nicht geprüft: Der Server darf pro Prüfung nur eine begrenzte Zahl ausgehender Anfragen stellen und hat sie aufgebraucht. Gezeigt ist, was bis dahin fertig war. Prüfe einen kürzeren Text oder weniger Aussagen auf einmal.`
          : `${f.stopped} claim(s) not checked: the server may make only a limited number of outgoing requests per check and used them all. What is shown was finished before that. Check a shorter text, or fewer claims at once.`
        : f.stoppedBecause === "invalid_key"
          ? de
            ? `${f.stopped} Aussage(n) nicht geprüft: Ein Anbieter hat den Schlüssel mitten in der Prüfung abgelehnt. Gezeigt ist, was bis dahin fertig war.`
            : `${f.stopped} claim(s) not checked: a provider rejected the key part-way through. What is shown was finished before that.`
          : de
            ? `${f.stopped} Aussage(n) nicht geprüft: Bei einem Anbieter ist das Guthaben oder Kontingent aufgebraucht. Gezeigt ist, was bis dahin fertig war.`
            : `${f.stopped} claim(s) not checked: a provider has no credit or quota left. What is shown was finished before that.`,
    );
  if (f.searchDegraded && f.searchDegraded.length > 0) {
    const names = f.searchDegraded.join(", ");
    out.push(
      de
        ? `Einige Suchmaschinen hinter deiner SearXNG-Instanz haben nicht geantwortet (${names}): Die Suche kann unvollständig gewesen sein. „Nicht prüfbar“ heißt dann nicht, dass es keine Quelle gibt.`
        : `Some search engines behind your SearXNG instance did not answer (${names}): the search may have been incomplete. "Unverifiable" then does not mean no source exists.`,
    );
  }
  if (f.overCap > 0)
    out.push(
      de
        ? `${f.overCap} weitere Aussage(n) wurden nicht geprüft (Maximum pro Prüfung).`
        : `${f.overCap} further claim(s) were not checked (maximum per check).`,
    );
  if (f.failedChunks > 0)
    out.push(
      de
        ? `${f.failedChunks} Abschnitt(e) des langen Textes konnten nicht gelesen werden: Aussagen daraus fehlen.`
        : `${f.failedChunks} section(s) of the long text could not be read: statements from them are missing.`,
    );
  if (f.unlocated > 0) {
    const shown = (f.unlocatedQuotes ?? [])
      .slice(0, 5)
      .map((q) => `„${q.length > 90 ? q.slice(0, 90) + "…" : q}“`);
    const more = f.unlocated - shown.length;
    const list = shown.length
      ? ` ${de ? "Zum Beispiel" : "For example"}: ${shown.join(" ")}${more > 0 ? (de ? ` (und ${more} weitere)` : ` (and ${more} more)`) : ""}`
      : "";
    out.push(
      de
        ? `${f.unlocated} erkannte Aussage(n) konnten dem Text nicht eindeutig zugeordnet werden und fehlen.${list}`
        : `${f.unlocated} detected statement(s) could not be matched to the text and are left out.${list}`,
    );
  }
  if (f.judgeRejected > 0)
    out.push(
      de
        ? `${f.judgeRejected} Urteil(e) wurden nach einer zweiten Prüfung zurückgenommen.`
        : `${f.judgeRejected} verdict(s) were withdrawn after a second review.`,
    );
  if (f.opinionsFailed)
    out.push(de ? "Die Analyse der Meinungen ist fehlgeschlagen." : "The opinion analysis failed.");
  if (f.neutralityFailed)
    out.push(
      de ? "Die Neutralität konnte nicht bewertet werden." : "Neutrality could not be rated.",
    );
  return out;
}
