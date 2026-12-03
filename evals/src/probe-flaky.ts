// Dev probe: how often does the segment step return no fact claim for one sentence, with and without reasoning cap.
import {
  OpenAICompatibleProvider,
  PROVIDER_PRESETS,
  segmentText,
  type LLMProvider,
} from "@ez-factcheck/core";
process.loadEnvFile(new URL("../../.env", import.meta.url));
const preset = PROVIDER_PRESETS.openrouter;
const real = new OpenAICompatibleProvider({
  ...preset.connection,
  apiKey: process.env["OPENROUTER_API_KEY"] ?? "",
});
const text =
  process.argv[2] ??
  "The Paris Agreement was adopted in 2015, and it is obviously a total failure.";
const uncapped: LLMProvider = {
  id: real.id,
  supportsVision: real.supportsVision,
  generateStructured: (a) => real.generateStructured({ ...a, reasoningEffort: undefined as never }),
};
for (const [name, llm] of [
  ["default (no cap)", uncapped],
  ["low", real],
] as const) {
  let empty = 0;
  for (let i = 0; i < 10; i++) {
    const r = await segmentText({ llm, model: preset.models.extract, text, maxClaims: 15 });
    if (r.claims.length === 0) empty++;
  }
  console.log(`${name}: ${empty}/10 runs without a claim`);
}
