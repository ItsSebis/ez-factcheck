/**
 * The extension manifest (Manifest V3). Permissions are the minimum the features need:
 * - activeTab: read the page or take a screenshot of the tab the user just acted on (toolbar click or right-click)
 * - scripting: run the page-text extractor in that tab (only with activeTab's grant)
 * - sidePanel, contextMenus, storage: the panel, the "EZ-Check this" menu entry, keys and settings
 * There is NO host permission. The one server the user chooses is requested at run time as an optional
 * permission for exactly that address (see server-url.ts). A test pins this list.
 */
export function buildManifest(opts: { version: string; e2e?: boolean }): Record<string, unknown> {
  return {
    manifest_version: 3,
    name: "EZ-Factcheck",
    version: opts.version,
    description:
      "Check the claims in selected text, a page or a screenshot against reliable sources. Bring your own API key.",
    minimum_chrome_version: "116",
    icons: { "16": "icon-16.png", "48": "icon-48.png", "128": "icon-128.png" },
    action: {
      default_title: "EZ-Factcheck",
      default_icon: { "16": "icon-16.png", "48": "icon-48.png" },
    },
    side_panel: { default_path: "sidepanel.html" },
    background: { service_worker: "background.js", type: "module" },
    permissions: ["activeTab", "scripting", "sidePanel", "contextMenus", "storage"],
    // Not granted at install: the user approves one server address in the panel's settings.
    optional_host_permissions: ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"],
    // Test builds only. Automation cannot click the toolbar icon (which grants activeTab) or the permission
    // prompt, and capturing a tab needs <all_urls> or activeTab, so the test build grants host access up front.
    // The released build has none of this; the production flow is covered by the unit tests and a manual check.
    ...(opts.e2e ? { host_permissions: ["<all_urls>"] } : {}),
  };
}
