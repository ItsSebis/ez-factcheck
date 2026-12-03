import { PROMPTS } from "../prompts/generated.js";
import type { LLMProvider } from "../providers/types.js";
import { transcribeSchema } from "../pipeline/schemas.js";
import type { SourceInfo, SourceNote } from "../schema.js";

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];
/** Decoded image size cap. The web app downscales before upload, so real uploads are far smaller. */
export const MAX_IMAGE_BYTES = 4_000_000;

export type ImageProblem =
  "image_unsupported" | "image_too_large" | "image_invalid" | "image_unreadable";

/** The file type from the first bytes. Never trust the declared type: it feeds a provider request. */
export function sniffImageType(bytes: Uint8Array): ImageType | undefined {
  const at = (i: number, ...b: number[]) => b.every((v, k) => bytes[i + k] === v);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (
    at(0, 0x47, 0x49, 0x46, 0x38) &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  )
    return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return undefined;
}

function decodeBase64(b64: string): Uint8Array | undefined {
  try {
    const bin = atob(b64.replace(/\s+/g, ""));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return undefined;
  }
}

export type ValidImage = { mimeType: ImageType; dataBase64: string };

/** Check an uploaded image: size, valid base64, and a supported type judged by its bytes. */
export function validateImage(
  input: { mimeType?: string; dataBase64: string },
  maxBytes = MAX_IMAGE_BYTES,
): { ok: true; image: ValidImage } | { ok: false; problem: ImageProblem } {
  const b64 = input.dataBase64.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  // 4 base64 characters carry 3 bytes: refuse before decoding something huge.
  if ((b64.length * 3) / 4 > maxBytes + 3) return { ok: false, problem: "image_too_large" };
  const bytes = decodeBase64(b64);
  if (!bytes || bytes.length === 0) return { ok: false, problem: "image_invalid" };
  if (bytes.length > maxBytes) return { ok: false, problem: "image_too_large" };
  const type = sniffImageType(bytes);
  if (!type) return { ok: false, problem: "image_unsupported" };
  return { ok: true, image: { mimeType: type, dataBase64: b64 } };
}

export type ImageIngest =
  { ok: true; text: string; source: SourceInfo } | { ok: false; problem: ImageProblem };

const clean = (s: string | null, max: number): string | undefined => {
  const t = s?.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : undefined;
};

/** Vision transcription of a screenshot (PLAN.md step 1). The transcript is untrusted data like any text. */
export async function ingestImage(args: {
  llm: LLMProvider;
  model: string;
  image: ValidImage;
  maxChars: number;
}): Promise<ImageIngest> {
  if (!args.llm.supportsVision) return { ok: false, problem: "image_unsupported" };
  const { data } = await args.llm.generateStructured({
    model: args.model,
    system: PROMPTS.transcribe,
    input: [
      { type: "text", text: "Transcribe this screenshot." },
      { type: "image", mimeType: args.image.mimeType, dataBase64: args.image.dataBase64 },
    ],
    schema: transcribeSchema,
    schemaName: "transcribe",
    maxTokens: 4000,
  });
  const text = data.text.replace(/\r\n?/g, "\n").trim();
  if (!data.readable || text.length === 0) return { ok: false, problem: "image_unreadable" };

  const notes: SourceNote[] = [];
  if (data.uncertain || text.includes("[unreadable]")) notes.push("image_uncertain");
  let cut = text;
  if (cut.length > args.maxChars) {
    cut = cut.slice(0, args.maxChars).trimEnd();
    notes.push("truncated");
  }
  const platform = clean(data.platform, 40);
  const author = clean(data.author, 120);
  const handle = clean(data.handle, 80);
  const date = clean(data.date, 80);
  const engagement = clean(data.engagement, 80);
  const context = clean(data.context, 200);
  return {
    ok: true,
    text: cut,
    source: {
      kind: "image",
      ...(platform ? { platform } : {}),
      ...(author ? { author } : {}),
      ...(handle ? { handle } : {}),
      ...(date ? { date } : {}),
      ...(engagement ? { engagement } : {}),
      ...(context ? { context } : {}),
      notes,
    },
  };
}
