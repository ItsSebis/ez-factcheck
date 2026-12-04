import { decide, type Decision } from "../decide.js";
import type { ModelsByRole } from "../providers/model-presets.js";
import { BudgetExceededError, withBudget, type RunBudget } from "../providers/budget.js";
import {
  ProviderError,
  type LLMProvider,
  type ProviderErrorKind,
  type SearchProvider,
} from "../providers/types.js";
import {
  resultSchema,
  type Claim,
  type Grade,
  type Language,
  type Opinion,
  type Result,
  type SourceInfo,
  type Verdict,
} from "../schema.js";
import { discoverUnlisted, searchForClaim, type ListedHit, type UnlistedHit } from "../search.js";
import {
  DEFAULT_SCORING,
  factfulnessGrade,
  neutralityGrade,
  opinionShareGrade,
} from "../scoring.js";
import { claimCacheKey, type ClaimCache } from "../cache.js";
import type { SourcePolicy } from "../sources.js";
import { analyzeOpinions, judgeNeutrality, reformulateQuery } from "./analysis.js";
import { gatherEvidence, type RejectedEvidence, type VerifiedEvidence } from "./evidence.js";
import {
  explainClaim,
  limitations,
  sourceLimitations,
  summarize,
  type ClaimNote,
  type LimitationFacts,
} from "./explain.js";
import { judgeVerdict } from "./judge.js";
import { formatRefPeriod, parseRefPeriod } from "./ref-period.js";
import { segmentText, type ClaimDraft } from "./segment.js";

export type CheckDeps = {
  llm: LLMProvider;
  /** Without a search provider claims stay unverifiable with a clear "add a search key" note. */
  search?: SearchProvider | undefined;
  policy: SourcePolicy;
  models: ModelsByRole;
  budget: RunBudget;
  now?: () => Date;
  /** Optional verdict cache (see cache.ts). */
  cache?: ClaimCache;
  /**
   * Source discovery (M5b), off by default: when claims end without any allow-listed hit, one open-web
   * search per run looks for unlisted domains to suggest for review. They are reported in an
   * `unlisted_sources` event (domain, url, title) and never cited or used as evidence.
   */
  discoverSources?: boolean;
};

export type CheckConfig = {
  maxInputChars: number;
  /** Fact claims per run (PLAN.md default 15). */
  maxClaims: number;
  /** Sources the model reads per claim. */
  maxSourcesPerClaim: number;
  maxExcerptChars: number;
  /** Claims verified in parallel. */
  concurrency: number;
};

export const DEFAULT_CHECK_CONFIG: CheckConfig = {
  maxInputChars: 8000,
  maxClaims: 15,
  maxSourcesPerClaim: 4,
  maxExcerptChars: 3000,
  concurrency: 3,
};

export type CheckStage =
  | "fetching"
  | "transcribing"
  | "reading"
  | "segmenting"
  | "checking"
  | "opinions"
  | "neutrality"
  | "scoring";

export type CheckEvent =
  | { type: "stage"; stage: CheckStage }
  | { type: "claims_found"; claims: number; opinions: number }
  /** What the reading step found and lost, for the debug report. Quotes are cut to 200 characters. */
  | {
      type: "segmentation";
      language: string;
      textLength: number;
      claims: number;
      opinions: number;
      overCap: number;
      failedChunks: number;
      unlocated: { quote: string; type: string }[];
    }
  | { type: "claim_checked"; done: number; total: number; claim: Claim }
  /**
   * Why a claim got its verdict: for logs, evals and debugging. Contains hosts and reason codes
   * only, never claim or input text.
   */
  | {
      type: "claim_diagnostics";
      claimId: string;
      explanationKey: ClaimNote;
      searches: number;
      evidenceKept: number;
      rejected: { host: string; reason: string }[];
    }
  /**
   * For the debug report only: the search query (which contains claim words), what each kept source
   * said, and the verdict before the second review. Not for logs.
   */
  | {
      type: "claim_debug";
      claimId: string;
      query: string;
      kept: { url: string; publisher: string; tier: number; stance: string; date?: string }[];
      decided?: string;
    }
  /** A non-fatal problem while checking one claim. The message is redacted (never contains keys). */
  | {
      type: "warning";
      claimId: string;
      kind: ProviderErrorKind | "budget" | "internal";
      message: string;
      /** Which provider failed, when known (never a key). */
      provider?: string;
    }
  /** Domains found but not on the source list: never cited, kept for source suggestions (M5b). */
  | { type: "unlisted_sources"; sources: UnlistedHit[] }
  | { type: "result"; result: Result; stats: { searches: number; searchCredits: number } }
  | {
      type: "error";
      error: {
        kind: ProviderErrorKind | "input_too_long" | "empty_input" | "ingest_failed" | "internal";
        message: string;
        /** For `ingest_failed`: why the page or image could not be read (UrlProblem or ImageProblem). */
        problem?: string;
      };
    };

const FATAL_KINDS: ReadonlySet<ProviderErrorKind> = new Set([
  "invalid_key",
  "quota_exhausted",
  "request_limit",
]);

/** Errors that make every further call pointless: stop the whole run. */
function isFatal(e: unknown): e is ProviderError {
  return e instanceof ProviderError && FATAL_KINDS.has(e.kind);
}

export function normalizeInput(text: string): string {
  return text.replace(/\r\n?/g, "\n").trim();
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };
const settle = <T>(p: Promise<T>): Promise<Settled<T>> =>
  p.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );

/** Run `fn` over items with bounded parallelism, yielding each result as soon as it is ready. */
async function* completeInParallel<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): AsyncGenerator<{ index: number; value: R }> {
  type Done = { index: number; value: R } | { index: number; error: unknown };
  const running = new Map<number, Promise<Done>>();
  let next = 0;
  while (next < items.length || running.size > 0) {
    while (running.size < limit && next < items.length) {
      const index = next++;
      running.set(
        index,
        fn(items[index] as T, index).then(
          (value): Done => ({ index, value }),
          (error: unknown): Done => ({ index, error }),
        ),
      );
    }
    const done = await Promise.race(running.values());
    running.delete(done.index);
    if ("error" in done) throw done.error;
    yield done;
  }
}

type ClaimOutcome = {
  claim: Claim;
  kind: "ok" | "no_search" | "budget" | "error" | "judge_rejected" | "stopped";
  unlisted: UnlistedHit[];
  /** Search engines behind the search provider that did not answer for this claim (SearXNG). */
  degraded?: string[];
  /** Set when no allow-listed page came back for this claim: the query to use for source discovery. */
  discoveryQuery?: string;
  /** Why a claim ended as "error" or "judge_rejected" (for diagnostics, not shown as the explanation). */
  warning?: {
    kind: ProviderErrorKind | "budget" | "internal";
    message: string;
    /** Which provider failed (for "your SearXNG instance did not deliver"). Not shown. */
    provider?: string;
  };
  diagnostics?: {
    explanationKey: ClaimNote;
    searches: number;
    evidenceKept: number;
    rejected: { host: string; reason: string }[];
    query?: string;
    kept?: { url: string; publisher: string; tier: number; stance: string; date?: string }[];
    decided?: string;
  };
};

/**
 * Check one claim. Evidence gathering is LLM work, the verdict is code (decide.ts),
 * and a second model call can only downgrade it. A verdict of true, false or misleading
 * exists only if allow-listed, verbatim-verified sources back it.
 */
async function checkClaim(
  draft: ClaimDraft,
  ctx: { deps: CheckDeps; llm: LLMProvider; cfg: CheckConfig; lang: Language },
): Promise<ClaimOutcome> {
  const { deps, llm, cfg, lang } = ctx;
  const refPeriod = parseRefPeriod(draft.refPeriod, (deps.now ?? (() => new Date()))());
  const refLabel = formatRefPeriod(refPeriod);
  const base = {
    id: draft.id,
    text: draft.text,
    span: draft.span,
    ...(refLabel ? { refPeriod: refLabel } : {}),
  };
  const unlisted: UnlistedHit[] = [];
  let discoveryQuery: string | undefined;
  const degraded: string[] = [];
  const noteDegraded = (names: readonly string[]) => {
    for (const n of names) if (!degraded.includes(n)) degraded.push(n);
  };
  let warning: ClaimOutcome["warning"];
  let diagnostics: ClaimOutcome["diagnostics"];

  const make = (
    kind: ClaimOutcome["kind"],
    verdict: Verdict,
    confidence: Claim["confidence"],
    note: ClaimNote,
    detail: Parameters<typeof explainClaim>[2] = {},
    sources: Claim["sources"] = [],
  ): ClaimOutcome => ({
    kind,
    unlisted,
    ...(degraded.length ? { degraded: [...degraded] } : {}),
    ...(discoveryQuery ? { discoveryQuery } : {}),
    ...(warning ? { warning } : {}),
    ...(diagnostics ? { diagnostics: { ...diagnostics, explanationKey: note } } : {}),
    claim: { ...base, verdict, confidence, explanation: explainClaim(note, lang, detail), sources },
  });

  if (!draft.checkable) {
    const d = decide({ checkable: false, evidence: [] }, { now: new Date(0) });
    return make("ok", d.verdict, d.confidence, d.explanationKey);
  }
  if (!deps.search || !draft.searchQuery)
    return make("no_search", "unverifiable", "low", "unverifiable_no_search_key");

  try {
    const cacheKey = deps.cache
      ? await claimCacheKey({
          text: draft.text,
          language: lang,
          refPeriod: refLabel,
          policyVersion: deps.policy.version,
          models: deps.models,
        })
      : undefined;
    const cached = cacheKey ? await deps.cache?.get(cacheKey) : undefined;
    if (cached) {
      return {
        kind: "ok",
        unlisted,
        claim: {
          ...base,
          verdict: cached.verdict,
          confidence: cached.confidence,
          explanation: cached.explanation,
          sources: cached.sources,
        },
      };
    }
    const query = draft.searchQuery;
    const found = await searchForClaim({
      provider: deps.search,
      policy: deps.policy,
      budget: deps.budget,
      query,
      reformulate: () =>
        reformulateQuery({
          llm,
          model: deps.models.extract,
          claimText: draft.text,
          failedQuery: query,
        }),
      max: cfg.maxSourcesPerClaim + 2,
    });
    unlisted.push(...found.unlisted);
    noteDegraded(found.degraded);

    if (found.skipped === "budget" && found.hits.length === 0)
      return make("budget", "unverifiable", "low", "unverifiable_budget");

    // Best tier first (stable), then the few the model reads.
    const hostByUrl = new Map<string, string>();
    const read = async (candidates: readonly ListedHit[]) => {
      const hits = [...candidates]
        .sort((a, b) => a.entry.tier - b.entry.tier)
        .slice(0, cfg.maxSourcesPerClaim);
      for (const h of hits) hostByUrl.set(h.url, h.host);
      return hits.length
        ? gatherEvidence({
            llm,
            model: deps.models.verify,
            claimText: draft.text,
            hits,
            maxExcerptChars: cfg.maxExcerptChars,
            ...(refPeriod.kind === "present"
              ? { presentAt: (deps.now ?? (() => new Date()))() }
              : {}),
          })
        : { evidence: [] as VerifiedEvidence[], rejected: [] as RejectedEvidence[] };
    };

    let searches = found.searches;
    let anyListed = found.hits.length > 0;
    let gathered = await read(found.hits);

    // Hits that yield no usable evidence (other definitions, bare tables, off-topic pages) get one
    // more try with a reformulated query, unless the no-hit path already reformulated.
    if (gathered.evidence.length === 0 && found.searches === 1 && !found.skipped) {
      const second = (
        await reformulateQuery({
          llm,
          model: deps.models.extract,
          claimText: draft.text,
          failedQuery: query,
        })
      ).trim();
      if (second && second !== query) {
        const more = await searchForClaim({
          provider: deps.search,
          policy: deps.policy,
          budget: deps.budget,
          query: second,
          max: cfg.maxSourcesPerClaim + 2,
        });
        unlisted.push(...more.unlisted);
        noteDegraded(more.degraded);
        searches += more.searches;
        if (more.hits.length > 0) anyListed = true;
        const fresh = more.hits.filter((h) => !hostByUrl.has(h.url));
        const extra = await read(fresh);
        gathered = {
          evidence: extra.evidence,
          rejected: [...gathered.rejected, ...extra.rejected],
        };
      }
    }

    if (!anyListed) discoveryQuery = query;
    diagnostics = {
      explanationKey: "vague_guess", // replaced with the real key in make()
      searches,
      evidenceKept: gathered.evidence.length,
      rejected: gathered.rejected.map((r) => ({
        host: hostByUrl.get(r.url) ?? "unknown",
        reason: r.reason,
      })),
      query,
      kept: gathered.evidence.map((e) => ({
        url: e.url,
        publisher: e.publisher,
        tier: e.tier,
        stance: e.stance,
        ...(e.date ? { date: e.date } : {}),
      })),
    };

    const decision: Decision<VerifiedEvidence> = decide(
      { checkable: true, evidence: gathered.evidence },
      { now: (deps.now ?? (() => new Date()))(), recency: refPeriod.kind === "present" },
    );

    if (diagnostics) diagnostics.decided = decision.verdict;
    if (
      decision.verdict === "true" ||
      decision.verdict === "false" ||
      decision.verdict === "misleading"
    ) {
      const judged = await judgeVerdict({
        llm,
        model: deps.models.judge,
        claimText: draft.text,
        verdict: decision.verdict,
        ...(decision.missingContext ? { missingContext: decision.missingContext } : {}),
        sources: decision.used,
      });
      if (!judged.supportsVerdict) {
        warning = { kind: "internal", message: `judge: ${judged.reason}`.slice(0, 300) };
        return make("judge_rejected", "unverifiable", "low", "unverifiable_judge_rejected");
      }
    }

    const sources: Claim["sources"] = decision.used.map((u) => ({
      title: u.title,
      publisher: u.publisher,
      url: u.url,
      ...(u.date ? { date: u.date } : {}),
      tier: u.tier,
      stance: u.stance,
      passage: u.passage,
    }));
    const outcome = make(
      "ok",
      decision.verdict,
      decision.confidence,
      decision.explanationKey,
      {
        sources: decision.used.map((u) => u.publisher),
        outdated: decision.flags.outdated,
        ...(decision.missingContext ? { missingContext: decision.missingContext } : {}),
      },
      sources,
    );
    if (cacheKey && (decision.verdict === "true" || decision.verdict === "false"))
      await deps.cache?.set(cacheKey, {
        verdict: decision.verdict,
        confidence: decision.confidence,
        explanation: outcome.claim.explanation,
        sources,
      });
    return outcome;
  } catch (e) {
    if (isFatal(e)) throw e;
    if (e instanceof BudgetExceededError) {
      warning = { kind: "budget", message: e.message };
      return make("budget", "unverifiable", "low", "unverifiable_budget");
    }
    warning =
      e instanceof ProviderError
        ? { kind: e.kind, message: e.message, provider: e.provider }
        : { kind: "internal", message: e instanceof Error ? e.constructor.name : "unknown error" };
    return make("error", "unverifiable", "low", "unverifiable_error");
  }
}

/**
 * The whole check as an async generator of progress events, so SSE, a polled job or a test can
 * drive it. It never throws: failures arrive as a final `error` event.
 */
export async function* runCheck(
  input: { text: string; source?: SourceInfo },
  deps: CheckDeps,
  config: Partial<CheckConfig> = {},
): AsyncGenerator<CheckEvent> {
  const cfg = { ...DEFAULT_CHECK_CONFIG, ...config };
  const text = normalizeInput(input.text);
  if (!text) {
    yield { type: "error", error: { kind: "empty_input", message: "The text is empty." } };
    return;
  }
  if (text.length > cfg.maxInputChars) {
    yield {
      type: "error",
      error: {
        kind: "input_too_long",
        message: `The text is longer than ${cfg.maxInputChars} characters.`,
      },
    };
    return;
  }

  try {
    yield* pipeline(text, deps, cfg, input.source);
  } catch (e) {
    if (e instanceof ProviderError)
      yield { type: "error", error: { kind: e.kind, message: e.message } };
    else if (e instanceof BudgetExceededError)
      yield { type: "error", error: { kind: "internal", message: e.message } };
    else
      yield {
        type: "error",
        error: { kind: "internal", message: "Unexpected error while checking." },
      };
  }
}

async function* pipeline(
  text: string,
  deps: CheckDeps,
  cfg: CheckConfig,
  source: SourceInfo | undefined,
): AsyncGenerator<CheckEvent> {
  const llm = withBudget(deps.llm, deps.budget);
  const now = deps.now ?? (() => new Date());

  yield { type: "stage", stage: "reading" };
  yield { type: "stage", stage: "segmenting" };
  const seg = await segmentText({
    llm,
    model: deps.models.extract,
    text,
    maxClaims: cfg.maxClaims,
    longTextEffort: "low",
  });
  const lang = seg.language;
  yield { type: "claims_found", claims: seg.claims.length, opinions: seg.opinions.length };
  yield {
    type: "segmentation",
    language: seg.language,
    textLength: text.length,
    claims: seg.claims.length,
    opinions: seg.opinions.length,
    overCap: seg.droppedOverCap,
    failedChunks: seg.failedChunks,
    unlocated: seg.unlocated,
  };

  const noStatements = seg.claims.length === 0 && seg.opinions.length === 0;

  // Opinion analysis and the neutrality rating run alongside the claim checks.
  const opinionsP = settle(
    analyzeOpinions({ llm, model: deps.models.verify, opinions: seg.opinions }),
  );
  const neutralityP = noStatements
    ? undefined
    : settle(judgeNeutrality({ llm, model: deps.models.judge, text }));

  yield { type: "stage", stage: "checking" };
  const outcomes: ClaimOutcome[] = [];
  let done = 0;
  // A provider that refuses (no credit, quota, key) ends the checking, but what is finished stays.
  let stopped: ProviderError | undefined;
  const stoppedOutcome = (d: ClaimDraft): ClaimOutcome => {
    const refLabel = formatRefPeriod(
      parseRefPeriod(d.refPeriod, (deps.now ?? (() => new Date()))()),
    );
    return {
      kind: "stopped",
      unlisted: [],
      claim: {
        id: d.id,
        text: d.text,
        span: d.span,
        ...(refLabel ? { refPeriod: refLabel } : {}),
        verdict: "unverifiable",
        confidence: "low",
        explanation: explainClaim("unverifiable_stopped", lang, {}),
        sources: [],
      },
      ...(stopped ? { warning: { kind: stopped.kind, message: stopped.message } } : {}),
    };
  };
  for await (const { value } of completeInParallel(seg.claims, cfg.concurrency, async (d) => {
    if (stopped) return stoppedOutcome(d);
    try {
      return await checkClaim(d, { deps, llm, cfg, lang });
    } catch (e) {
      if (!isFatal(e)) throw e;
      stopped ??= e;
      return stoppedOutcome(d);
    }
  })) {
    outcomes.push(value);
    done += 1;
    yield { type: "claim_checked", done, total: seg.claims.length, claim: value.claim };
    if (value.warning) yield { type: "warning", claimId: value.claim.id, ...value.warning };
    if (value.diagnostics) {
      const { query, kept, decided, ...plain } = value.diagnostics;
      yield { type: "claim_diagnostics", claimId: value.claim.id, ...plain };
      if (query !== undefined)
        yield {
          type: "claim_debug",
          claimId: value.claim.id,
          query,
          kept: kept ?? [],
          ...(decided ? { decided } : {}),
        };
    }
  }
  outcomes.sort((a, b) => a.claim.span[0] - b.claim.span[0]);
  // Nothing finished before the provider refused: there is nothing to keep, so say what went wrong.
  if (stopped && !outcomes.some((o) => o.kind === "ok" && o.claim.verdict !== "vague_guess"))
    throw stopped;

  const unlistedByHost = new Map<string, UnlistedHit>();
  // Source discovery: at most one open-web search per run, for the first claim with no listed hit.
  const target = outcomes.find((o) => o.discoveryQuery);
  if (deps.discoverSources && deps.search && target?.discoveryQuery) {
    try {
      const found = await discoverUnlisted({
        provider: deps.search,
        policy: deps.policy,
        budget: deps.budget,
        query: target.discoveryQuery,
      });
      for (const u of found.unlisted) unlistedByHost.set(u.host, u);
    } catch {
      // Discovery is optional: a failed search must never change the result.
    }
  }
  for (const o of outcomes)
    for (const u of o.unlisted) if (!unlistedByHost.has(u.host)) unlistedByHost.set(u.host, u);
  if (unlistedByHost.size > 0)
    yield { type: "unlisted_sources", sources: [...unlistedByHost.values()] };

  yield { type: "stage", stage: "opinions" };
  const opinionsRes = await opinionsP;
  if (!stopped && !opinionsRes.ok && isFatal(opinionsRes.error)) throw opinionsRes.error;

  yield { type: "stage", stage: "neutrality" };
  const neutralityRes = neutralityP ? await neutralityP : undefined;
  if (!stopped && neutralityRes && !neutralityRes.ok && isFatal(neutralityRes.error))
    throw neutralityRes.error;

  yield { type: "stage", stage: "scoring" };

  const analysis = opinionsRes.ok ? opinionsRes.value.byId : new Map();
  const opinions: Opinion[] = seg.opinions.map((o) => {
    const a = analysis.get(o.id);
    return {
      id: o.id,
      text: o.quote,
      span: o.span,
      kind: o.kind,
      underlyingAssumption: a?.underlyingAssumption ?? "",
      howToWeigh: a?.howToWeigh ?? [],
      howToCriticise: a?.howToCriticise ?? [],
      questionsToAsk: a?.questionsToAsk ?? [],
    };
  });
  const claims = outcomes.map((o) => o.claim);

  const count = (v: Verdict) => claims.filter((c) => c.verdict === v).length;
  const neutrality: Grade = !neutralityRes
    ? {
        score: null,
        why: lang === "de" ? "Nichts zu bewerten." : "Nothing to rate.",
      }
    : neutralityRes.ok
      ? neutralityGrade(neutralityRes.value, lang)
      : {
          score: null,
          why: lang === "de" ? "Konnte nicht bewertet werden." : "Could not be rated.",
        };

  const kinds = (k: ClaimOutcome["kind"]) => outcomes.filter((o) => o.kind === k).length;
  // Claims that ended in an error because the user's SearXNG instance gave nothing (named separately: the fix is theirs).
  const searxFailed = outcomes.filter(
    (o) => o.kind === "error" && o.warning?.provider === "searxng",
  ).length;
  // What the technical problems were, by kind and provider, so they are never just "a problem".
  const errorCauses = new Map<string, number>();
  for (const o of outcomes) {
    if (o.kind !== "error" || o.warning?.provider === "searxng") continue;
    const key = `${o.warning?.kind ?? "internal"}${o.warning?.provider ? ` (${o.warning.provider})` : ""}`;
    errorCauses.set(key, (errorCauses.get(key) ?? 0) + 1);
  }
  const facts: LimitationFacts = {
    errorCauses: [...errorCauses].map(([cause, count]) => `${cause} ×${count}`),
    noSearch: kinds("no_search"),
    budget: kinds("budget"),
    errors: kinds("error") - searxFailed,
    searxngFailed: searxFailed,
    stopped: kinds("stopped"),
    searchDegraded: [...new Set(outcomes.flatMap((o) => o.degraded ?? []))],
    ...(stopped &&
    (stopped.kind === "quota_exhausted" ||
      stopped.kind === "invalid_key" ||
      stopped.kind === "request_limit")
      ? { stoppedBecause: stopped.kind }
      : {}),
    overCap: seg.droppedOverCap,
    failedChunks: seg.failedChunks,
    unlocated: seg.droppedUnlocated,
    unlocatedQuotes: seg.unlocated.map((u) => u.quote),
    judgeRejected: kinds("judge_rejected"),
    languageUnsupported: seg.languageUnsupported,
    noStatements,
    opinionsFailed: !opinionsRes.ok || (opinionsRes.ok && opinionsRes.value.missing.length > 0),
    neutralityFailed: !!neutralityRes && !neutralityRes.ok,
  };

  const result: Result = {
    language: lang,
    text,
    claims,
    opinions,
    grades: {
      factfulness: factfulnessGrade(
        outcomes
          .filter((o) => o.kind === "ok" || o.kind === "judge_rejected")
          .map((o) => o.claim.verdict),
        lang,
        DEFAULT_SCORING,
        kinds("no_search") + kinds("budget") + kinds("error") + kinds("stopped"),
      ),
      neutrality,
      opinionShare: opinionShareGrade(
        {
          text,
          opinionSpans: opinions.map((o) => o.span),
          claimCount: claims.length,
          opinionCount: opinions.length,
        },
        lang,
      ),
    },
    summary: summarize(
      {
        claims: claims.length,
        true: count("true"),
        false: count("false"),
        misleading: count("misleading"),
        unchecked: count("unverifiable") + count("vague_guess"),
        opinions: opinions.length,
      },
      lang,
    ),
    limitations: [...sourceLimitations(source?.notes ?? [], lang), ...limitations(facts, lang)],
    meta: {
      createdAt: now().toISOString(),
      providerId: deps.llm.id,
      modelVersions: { ...deps.models },
      sourcePolicyVersion: deps.policy.version,
      ...(source ? { source } : {}),
      cost: {
        inputTokens: deps.budget.inputTokens,
        outputTokens: deps.budget.outputTokens,
        ...(deps.budget.costReported ? { estimatedUsd: deps.budget.costUsd } : {}),
      },
    },
  };

  // The schema is the last gate: spans in range and non-overlapping, ids unique.
  const checked = resultSchema.parse(result);
  yield {
    type: "result",
    result: checked,
    stats: { searches: deps.budget.searchesUsed, searchCredits: deps.budget.searchCredits },
  };
}
