import { extractPage } from "./extract";

// Injected into the page by the panel (see scripts/build-extract.mjs). It only defines a function;
// the panel calls it in a second step so that the result can be returned.
(globalThis as unknown as { __ezfcExtract: (max: number) => unknown }).__ezfcExtract = (max) =>
  extractPage(document as never, max);
