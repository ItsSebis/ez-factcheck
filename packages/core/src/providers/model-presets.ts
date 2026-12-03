import type { OpenAICompatibleConfig } from "./openai-compatible.js";
import { OPENAI_COMPATIBLE_PRESETS } from "./openai-compatible.js";

export type ModelRole = "extract" | "verify" | "judge";
export type ModelsByRole = Record<ModelRole, string>;

export type ProviderPreset = {
  label: string;
  connection: Omit<OpenAICompatibleConfig, "apiKey">;
  /** Suggested models per role. Users can change them in the settings page. */
  models: ModelsByRole;
  /** Where users create an API key (not a chat subscription). */
  signupUrl: string;
};

/**
 * Default models per preset, chosen 2026-12-02 from OpenRouter's live model list and the
 * Gemini key's model list (price and capability checked then; they change, so users can override).
 * Roles: extract = cheap and fast (segment, classify, atomize, evidence stance),
 * verify/judge = stronger (reads evidence, second-pass check).
 */
export const PROVIDER_PRESETS: Record<"openrouter" | "gemini", ProviderPreset> = {
  openrouter: {
    label: "OpenRouter",
    connection: OPENAI_COMPATIBLE_PRESETS.openrouter,
    models: {
      extract: "openai/gpt-5-nano",
      // Chosen 2026-12-03 from the golden evals (docs/models.md): same safety as deepseek-v4-pro,
      // about 3x faster (median 25 s against 82 s, worst case 101 s against 413 s), about 6x cheaper.
      verify: "anthropic/claude-haiku-5.5",
      judge: "anthropic/claude-haiku-5.5",
    },
    signupUrl: "https://openrouter.ai/keys",
  },
  gemini: {
    label: "Google Gemini",
    connection: OPENAI_COMPATIBLE_PRESETS.gemini,
    models: {
      extract: "gemini-3.5-flash-lite",
      // The stronger gemini-3.x/4 models returned 503 (capacity) or 429 (free-tier quota) on a
      // free key on 2026-12-02, so all roles use the one model that was reliably available.
      // Switch verify/judge to a stronger model once billing is enabled or capacity returns.
      verify: "gemini-3.5-flash-lite",
      judge: "gemini-3.5-flash-lite",
    },
    signupUrl: "https://aistudio.google.com/apikey",
  },
};
