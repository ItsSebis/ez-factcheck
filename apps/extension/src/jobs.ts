/** A check started from outside the panel (the right-click menu), handed over through chrome.storage.session. */
export const JOB_KEY = "ezfc.job";
export const MAX_TEXT_CHARS = 8000;

export type Job = { id: string; text: string; pageUrl?: string; at: number };

export function parseJob(value: unknown): Job | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v["id"] !== "string" || typeof v["text"] !== "string" || typeof v["at"] !== "number")
    return undefined;
  if (!v["text"].trim()) return undefined;
  const pageUrl = typeof v["pageUrl"] === "string" ? v["pageUrl"] : undefined;
  return { id: v["id"], text: v["text"], at: v["at"], ...(pageUrl ? { pageUrl } : {}) };
}
