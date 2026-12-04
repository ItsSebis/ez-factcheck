import { PROVIDER_PRESETS, type ModelsByRole } from "@ez-factcheck/core";

export type ProviderName = keyof typeof PROVIDER_PRESETS;
export const PROVIDER_NAMES = Object.keys(PROVIDER_PRESETS) as ProviderName[];

export const SEARCH_PROVIDER_NAMES = ["tavily", "brave", "searxng"] as const;
export type SearchProviderName = (typeof SEARCH_PROVIDER_NAMES)[number];

export type Settings = {
  provider: ProviderName;
  /** Whose key the search key is. Tavily unless chosen otherwise. */
  searchProvider: SearchProviderName;
  /** Address of the user's own SearXNG instance (only used with searchProvider "searxng"). Not a secret. */
  searchUrl: string;
  llmKey: string;
  /** Optional search key (Tavily or Brave). Without it claims end up "unverifiable". */
  searchKey: string;
  /** Model per role; empty string means "use the preset default". */
  models: Record<keyof ModelsByRole, string>;
  /** Keep the keys on this device (localStorage). Off: they live in this tab only (sessionStorage). */
  remember: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  provider: "openrouter",
  searchProvider: "tavily",
  searchUrl: "",
  llmKey: "",
  searchKey: "",
  models: { extract: "", verify: "", judge: "" },
  remember: false,
};

const PREFS_KEY = "ezfc.prefs";
const KEYS_KEY = "ezfc.keys";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type Stores = { local: Store; session: Store };

type Prefs = Pick<Settings, "provider" | "searchProvider" | "searchUrl" | "models" | "remember">;
type Keys = Pick<Settings, "llmKey" | "searchKey">;

function readJson(store: Store, key: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(store.getItem(key) ?? "null");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * Settings are split on purpose: preferences (provider, models) always sit in localStorage;
 * the keys sit in sessionStorage unless the user opts in to "remember on this device".
 */
export function loadSettings({ local, session }: Stores): Settings {
  const prefs = readJson(local, PREFS_KEY);
  const remember = prefs["remember"] === true;
  const provider = PROVIDER_NAMES.find((p) => p === prefs["provider"]) ?? DEFAULT_SETTINGS.provider;
  const searchProvider =
    SEARCH_PROVIDER_NAMES.find((p) => p === prefs["searchProvider"]) ??
    DEFAULT_SETTINGS.searchProvider;
  const m = (prefs["models"] ?? {}) as Record<string, unknown>;
  const keys = readJson(remember ? local : session, KEYS_KEY);
  return {
    provider,
    searchProvider,
    searchUrl: str(prefs["searchUrl"]),
    remember,
    models: { extract: str(m["extract"]), verify: str(m["verify"]), judge: str(m["judge"]) },
    llmKey: str(keys["llmKey"]),
    searchKey: str(keys["searchKey"]),
  };
}

export function saveSettings({ local, session }: Stores, s: Settings): void {
  const prefs: Prefs = {
    provider: s.provider,
    searchProvider: s.searchProvider,
    searchUrl: s.searchUrl,
    models: s.models,
    remember: s.remember,
  };
  const keys: Keys = { llmKey: s.llmKey, searchKey: s.searchKey };
  local.setItem(PREFS_KEY, JSON.stringify(prefs));
  // Keys go to exactly one place, and the other place is cleared.
  const [keep, drop] = s.remember ? [local, session] : [session, local];
  keep.setItem(KEYS_KEY, JSON.stringify(keys));
  drop.removeItem(KEYS_KEY);
}

export function clearKeys({ local, session }: Stores): void {
  local.removeItem(KEYS_KEY);
  session.removeItem(KEYS_KEY);
}

/** Effective model per role: the user's override or the preset default. */
export function effectiveModels(s: Settings): ModelsByRole {
  const d = PROVIDER_PRESETS[s.provider].models;
  return {
    extract: s.models.extract.trim() || d.extract,
    verify: s.models.verify.trim() || d.verify,
    judge: s.models.judge.trim() || d.judge,
  };
}

export const hasLlmKey = (s: Settings): boolean => s.llmKey.trim().length > 0;

/**
 * Whether a search is set up: SearXNG needs the instance address (a key is optional); the others
 * need their key. Without it claims end "unverifiable".
 */
export const hasSearch = (s: Settings): boolean =>
  s.searchProvider === "searxng" ? s.searchUrl.trim() !== "" : s.searchKey.trim() !== "";
