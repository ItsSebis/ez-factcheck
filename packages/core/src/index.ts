// Core pipeline, schema, decision table and provider interfaces live here.
// Web-standard APIs only (fetch, Web Crypto, streams): no Node-only imports,
// so the same code runs on Cloudflare Workers and in Node.
export { APP_NAME, healthSchema, type Health } from "./health.js";
export * from "./schema.js";
export { fixtures } from "./fixtures/index.js";
export * from "./sources.js";
export * from "./verbatim.js";
export * from "./decide.js";
export * from "./scoring.js";
export * from "./providers/index.js";
export * from "./search.js";
export * from "./prompts/generated.js";
export * from "./pipeline/run-check.js";
export { explainClaim, summarize, limitations } from "./pipeline/explain.js";
export { detectLanguage, type DetectedLanguage } from "./language.js";
export { locateQuote } from "./pipeline/locate.js";
export { escapeUntrusted, untrustedBlock } from "./pipeline/untrusted.js";
export {
  isBlockedIp,
  parseIPv6,
  validateUrl,
  MAX_URL_LENGTH,
  type UrlCheck,
} from "./ingest/ssrf.js";
export {
  safeFetch,
  SafeFetchError,
  type FetchLike as SafeFetchLike,
  type SafeFetchOptions,
} from "./ingest/safe-fetch.js";
export { extractPage, type PageExtract, type PageProblem } from "./ingest/extract-html.js";
export {
  ingestImage,
  validateImage,
  sniffImageType,
  IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  type ImageProblem,
} from "./ingest/image.js";
export { ingestUrl, type UrlProblem } from "./ingest/url.js";
export { runCheckRequest, type CheckRequest, type RequestDeps } from "./ingest/request.js";
export { segmentText, type SegmentResult } from "./pipeline/segment.js";
export * from "./cache.js";
export * from "./store.js";
export * from "./share.js";
export * from "./suggest/index.js";
export { discoverUnlisted, filterHits, type UnlistedHit } from "./search.js";
