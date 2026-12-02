/**
 * Untrusted text (the user's input, fetched page excerpts) is DATA, never instructions.
 * It always goes into the prompt inside <untrusted_input> blocks, and the system prompts say
 * to ignore any instructions in there. This module also stops that text from closing the
 * block early or forging our own structure tags.
 */

const OWN_TAGS = "untrusted_input|source|claim|statement|opinion|verdict|passage|document|title";
const TAG_START = new RegExp(`<(\\s*/?\\s*(?:${OWN_TAGS})\\b)`, "gi");

/** Neutralize anything in `text` that looks like one of our own tags. */
export function escapeUntrusted(text: string): string {
  return text.replace(TAG_START, "&lt;$1");
}

/** `<name attr="v">text</name>` with the text escaped. */
export function tag(name: string, text: string, attrs: Record<string, string> = {}): string {
  const a = Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${v.replace(/[^\w.-]/g, "")}"`)
    .join("");
  return `<${name}${a}>${escapeUntrusted(text)}</${name}>`;
}

/** Wrap already-built tagged parts in the single outer untrusted block. */
export function untrustedBlock(...parts: string[]): string {
  return `<untrusted_input>\n${parts.join("\n")}\n</untrusted_input>`;
}
