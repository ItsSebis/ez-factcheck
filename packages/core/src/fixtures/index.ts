import type { Result } from "../schema.js";
import { busDe } from "./bus-de.js";
import { noKeyDe } from "./nokey-de.js";
import { teaEn } from "./tea-en.js";

/** Invented sample results used by the mocked UI (M1) and tests. */
export const fixtures: { id: string; result: Result }[] = [
  { id: "bus-de", result: busDe },
  { id: "tea-en", result: teaEn },
  { id: "nokey-de", result: noKeyDe },
];
