import { JOB_KEY, type Job } from "./jobs";

export const MENU_ID = "ezfc-check-selection";

/** The part of the chrome API the background script uses, so a test can stand in for it. */
export type BackgroundApi = {
  runtime: { onInstalled: { addListener(cb: () => void): void } };
  contextMenus: {
    create(props: { id: string; title: string; contexts: string[] }): unknown;
    onClicked: {
      addListener(
        cb: (
          info: { menuItemId: string | number; selectionText?: string; pageUrl?: string },
          tab?: { id?: number },
        ) => void,
      ): void;
    };
  };
  sidePanel: {
    setPanelBehavior(b: { openPanelOnActionClick: boolean }): unknown;
    open(o: { tabId: number }): unknown;
  };
  storage: { session: { set(items: Record<string, unknown>): unknown } };
};

/**
 * Background (service worker): the right-click entry "EZ-Check this" and opening the side panel.
 * The selected text is handed to the panel as a job in session storage (memory, cleared when the
 * browser closes). The panel is opened first, inside the click, because opening it needs a user gesture.
 */
export function registerBackground(api: BackgroundApi, now: () => number = Date.now): void {
  api.runtime.onInstalled.addListener(() => {
    api.contextMenus.create({ id: MENU_ID, title: "EZ-Check this", contexts: ["selection"] });
    void api.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  });
  api.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== MENU_ID) return;
    const text = info.selectionText ?? "";
    if (tab?.id !== undefined) void api.sidePanel.open({ tabId: tab.id });
    if (!text.trim()) return;
    const job: Job = {
      id: `${now()}-${Math.random().toString(36).slice(2, 8)}`,
      text,
      at: now(),
      ...(info.pageUrl ? { pageUrl: info.pageUrl } : {}),
    };
    void api.storage.session.set({ [JOB_KEY]: job });
  });
}
