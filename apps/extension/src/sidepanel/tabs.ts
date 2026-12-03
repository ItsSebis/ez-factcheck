import { prepareImage, type CheckInput, type ImageProblemCode } from "@ez-factcheck/ui";
import type { PageText } from "../extract";
import { MAX_TEXT_CHARS } from "../jobs";

export type ReadProblem = "noTab" | "noSelection" | "cannotRead" | "empty" | "tooLong";
export type Read<T> = { ok: true; value: T } | { ok: false; problem: ReadProblem };

/**
 * The tab to act on. In the side panel that is the active tab of the window. If the panel was opened as a
 * page of its own (testing, or pinned in a tab), the active tab is the panel itself, so the most recently
 * used other web page tab is taken instead.
 */
export async function findTargetTab(): Promise<chrome.tabs.Tab | undefined> {
  const own = chrome.runtime.getURL("");
  const usable = (t: chrome.tabs.Tab) =>
    t.id !== undefined && !(t.url ?? "").startsWith(own) && !(t.url ?? "").startsWith("chrome://");
  const active = (await chrome.tabs.query({ active: true, currentWindow: true })).find(usable);
  if (active) return active;
  const all = await chrome.tabs.query({ currentWindow: true });
  return all.filter(usable).sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
}

export async function readSelection(): Promise<Read<string>> {
  const tab = await findTargetTab();
  if (tab?.id === undefined) return { ok: false, problem: "noTab" };
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => String(globalThis.getSelection?.() ?? ""),
    });
    const text = String(res?.result ?? "").trim();
    if (!text) return { ok: false, problem: "noSelection" };
    if (text.length > MAX_TEXT_CHARS) return { ok: false, problem: "tooLong" };
    return { ok: true, value: text };
  } catch {
    return { ok: false, problem: "cannotRead" };
  }
}

/** Inject the extractor, then call it. Two steps, because a function result cannot come from a file. */
export async function readPage(): Promise<Read<PageText>> {
  const tab = await findTargetTab();
  if (tab?.id === undefined) return { ok: false, problem: "noTab" };
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["extract.js"] });
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (max: number) =>
        (globalThis as unknown as { __ezfcExtract: (m: number) => unknown }).__ezfcExtract(max),
      args: [MAX_TEXT_CHARS],
    });
    const page = res?.result as PageText | undefined;
    if (!page || !page.text.trim()) return { ok: false, problem: "empty" };
    return { ok: true, value: page };
  } catch {
    return { ok: false, problem: "cannotRead" };
  }
}

/** A screenshot of the visible tab, scaled down by the same code the website uses. */
export async function readScreenshot(): Promise<
  | Read<Extract<CheckInput, { image: unknown }>>
  | { ok: false; problem: ImageProblemCode | ReadProblem }
> {
  const tab = await findTargetTab();
  if (tab?.id === undefined) return { ok: false, problem: "noTab" };
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    const blob = await (await fetch(dataUrl)).blob();
    const prepared = await prepareImage(new File([blob], "tab.png", { type: "image/png" }));
    if (!prepared.ok) return { ok: false, problem: prepared.problem };
    return {
      ok: true,
      value: {
        image: { dataBase64: prepared.image.dataBase64, mimeType: prepared.image.mimeType },
      },
    };
  } catch {
    return { ok: false, problem: "cannotRead" };
  }
}
