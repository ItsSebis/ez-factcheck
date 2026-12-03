/** Screenshots are downscaled in the browser before upload: smaller request, faster and cheaper reading. */
export const MAX_SIDE = 1600;
export const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
/** Refuse absurd files before even decoding them. */
export const MAX_FILE_BYTES = 20_000_000;

export type PreparedImage = { dataBase64: string; mimeType: string; previewUrl: string };
export type ImageProblemCode = "type" | "too_big" | "decode";

/** Size after fitting into MAX_SIDE, never enlarging. */
export function fitSize(w: number, h: number, max = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export function checkFile(file: { type: string; size: number }): ImageProblemCode | undefined {
  if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type)) return "type";
  if (file.size > MAX_FILE_BYTES) return "too_big";
  return undefined;
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Read a file; large images are scaled down and re-encoded as JPEG (PNG when transparency matters is not needed for text). */
export async function prepareImage(
  file: File,
): Promise<{ ok: true; image: PreparedImage } | { ok: false; problem: ImageProblemCode }> {
  const problem = checkFile(file);
  if (problem) return { ok: false, problem };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { ok: false, problem: "decode" };
  }
  const { width, height } = fitSize(bitmap.width, bitmap.height);
  // Small enough already: send the original bytes untouched.
  if (width === bitmap.width && file.size <= 1_500_000) {
    bitmap.close();
    const bytes = new Uint8Array(await file.arrayBuffer());
    return {
      ok: true,
      image: {
        dataBase64: toBase64(bytes),
        mimeType: file.type,
        previewUrl: URL.createObjectURL(file),
      },
    };
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { ok: false, problem: "decode" };
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
  if (!blob) return { ok: false, problem: "decode" };
  return {
    ok: true,
    image: {
      dataBase64: toBase64(new Uint8Array(await blob.arrayBuffer())),
      mimeType: "image/jpeg",
      previewUrl: URL.createObjectURL(blob),
    },
  };
}
