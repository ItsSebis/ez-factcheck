import { stringify } from "yaml";
import {
  blockEntrySchema,
  parseSourcePolicy,
  sourceEntrySchema,
  type BlockEntry,
  type SourceEntry,
  type SourcePolicy,
} from "../sources.js";

export type DraftResult = { ok: true; yaml: string } | { ok: false; error: string };

/**
 * A ready-to-paste `sources.yaml` entry. It is validated with the real entry schema and checked
 * against the current policy (duplicates, overlap with the blocklist) by building the policy
 * with the entry added and parsing it again. Nothing is written anywhere: a maintainer pastes it
 * into a pull request (CONTRIBUTING.md).
 */
export function draftSourceEntry(policy: SourcePolicy, input: unknown): DraftResult {
  const parsed = sourceEntrySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: issues(parsed.error.issues) };
  const entry: SourceEntry = parsed.data;
  return check(
    policy,
    { ...policy, sources: [...policy.sources, entry] },
    stringify([entry], { lineWidth: 100 }),
  );
}

export function draftBlockEntry(policy: SourcePolicy, input: unknown): DraftResult {
  const parsed = blockEntrySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: issues(parsed.error.issues) };
  const entry: BlockEntry = parsed.data;
  return check(
    policy,
    { ...policy, blocklist: [...policy.blocklist, entry] },
    stringify([entry], { lineWidth: 100 }),
  );
}

function issues(list: readonly { path: PropertyKey[]; message: string }[]): string {
  return list.map((i) => `${i.path.map(String).join(".") || "entry"}: ${i.message}`).join("; ");
}

function check(_old: SourcePolicy, next: SourcePolicy, yaml: string): DraftResult {
  try {
    // Round-trip through the real parser so the draft is proven valid, not assumed.
    parseSourcePolicy(stringify(next));
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  return { ok: true, yaml };
}
