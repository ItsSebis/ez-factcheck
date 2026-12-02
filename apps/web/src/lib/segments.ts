import type { Claim, Opinion } from "@ez-factcheck/core";

export type Item =
  | { kind: "claim"; id: string; span: [number, number]; claim: Claim }
  | { kind: "opinion"; id: string; span: [number, number]; opinion: Opinion };

export type Segment = { text: string; item?: Item };

export function toItems(claims: Claim[], opinions: Opinion[]): Item[] {
  return [
    ...claims.map((claim): Item => ({ kind: "claim", id: claim.id, span: claim.span, claim })),
    ...opinions.map((opinion): Item => ({
      kind: "opinion",
      id: opinion.id,
      span: opinion.span,
      opinion,
    })),
  ].sort((a, b) => a.span[0] - b.span[0]);
}

/** Split text into plain and highlighted segments. Spans must not overlap (enforced by the schema). */
export function buildSegments(text: string, items: Item[]): Segment[] {
  const out: Segment[] = [];
  let pos = 0;
  for (const item of [...items].sort((a, b) => a.span[0] - b.span[0])) {
    const [start, end] = item.span;
    if (start > pos) out.push({ text: text.slice(pos, start) });
    out.push({ text: text.slice(start, end), item });
    pos = end;
  }
  if (pos < text.length) out.push({ text: text.slice(pos) });
  return out;
}
