import { MAX_DOCUMENT_BYTES, type DocumentMimeType } from "./schema";

export type FileValidationError = "empty" | "oversized" | "unsupported" | "mismatched";

export type FileValidationResult =
  | { ok: true; mimeType: DocumentMimeType; bytes: Uint8Array }
  | { ok: false; reason: FileValidationError };

function detectSignature(bytes: Uint8Array): DocumentMimeType | null {
  // PDF: %PDF-
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return "application/pdf";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  return null;
}

function extensionMime(filename: string): DocumentMimeType | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  return null;
}

function declaredMime(type: string): DocumentMimeType | null {
  if (type === "application/pdf") return "application/pdf";
  if (type === "image/jpeg" || type === "image/jpg") return "image/jpeg";
  if (type === "image/png") return "image/png";
  return null;
}

/** Validates file size (<= 10 MB), extension/MIME type, and magic-byte signature. */
export async function validateDocumentFile(file: File): Promise<FileValidationResult> {
  if (file.size <= 0) return { ok: false, reason: "empty" };
  if (file.size > MAX_DOCUMENT_BYTES) return { ok: false, reason: "oversized" };

  const ext = extensionMime(file.name);
  const decl = file.type ? declaredMime(file.type) : null;
  if (!ext && !decl) return { ok: false, reason: "unsupported" };
  if (file.type && !decl) return { ok: false, reason: "unsupported" };
  if (ext && decl && ext !== decl) return { ok: false, reason: "mismatched" };

  const expected = ext ?? decl;
  if (!expected) return { ok: false, reason: "unsupported" };
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const actual = detectSignature(bytes);
  if (!actual || actual !== expected) {
    return { ok: false, reason: "mismatched" };
  }
  return { ok: true, mimeType: actual, bytes };
}

/** Strips JPEG APP1-APP15 (EXIF / GPS / XMP) segments from raw JPEG bytes as a fallback when canvas is unavailable. */
export function stripJpegMetadataBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const out: number[] = [0xff, 0xd8];
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) {
      for (let j = i; j < bytes.length; j++) out.push(bytes[j] ?? 0);
      break;
    }
    const marker = bytes[i + 1];
    if (marker === undefined) break;
    // Start of Scan (0xDA) or End of Image (0xD9): copy remainder untouched
    if (marker === 0xda || marker === 0xd9) {
      for (let j = i; j < bytes.length; j++) out.push(bytes[j] ?? 0);
      break;
    }
    // Standalone markers without length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(0xff, marker);
      i += 2;
      continue;
    }
    if (i + 3 >= bytes.length) break;
    const len = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    if (len < 2 || i + 2 + len > bytes.length) {
      for (let j = i; j < bytes.length; j++) out.push(bytes[j] ?? 0);
      break;
    }
    // Drop APP1..APP15 (EXIF/GPS/XMP/IPTC) and COM (0xFE)
    const isMeta = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMeta) {
      for (let j = i; j < i + 2 + len; j++) out.push(bytes[j] ?? 0);
    }
    i += 2 + len;
  }
  return new Uint8Array(out);
}

/** Strips PNG eXIf / tEXt / iTXt / zTXt metadata chunks from raw PNG bytes. */
export function stripPngMetadataBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8) return bytes;
  const out: number[] = Array.from(bytes.slice(0, 8));
  let i = 8;
  while (i + 12 <= bytes.length) {
    const len =
      (((bytes[i] ?? 0) << 24) |
        ((bytes[i + 1] ?? 0) << 16) |
        ((bytes[i + 2] ?? 0) << 8) |
        (bytes[i + 3] ?? 0)) >>>
      0;
    const type = String.fromCharCode(
      bytes[i + 4] ?? 0,
      bytes[i + 5] ?? 0,
      bytes[i + 6] ?? 0,
      bytes[i + 7] ?? 0,
    );
    const chunkEnd = i + 12 + len;
    if (chunkEnd > bytes.length) {
      for (let j = i; j < bytes.length; j++) out.push(bytes[j] ?? 0);
      break;
    }
    if (type !== "eXIf" && type !== "tEXt" && type !== "iTXt" && type !== "zTXt") {
      for (let j = i; j < chunkEnd; j++) out.push(bytes[j] ?? 0);
    }
    i = chunkEnd;
  }
  return new Uint8Array(out);
}

/**
 * Re-encodes an image via Canvas to strip all EXIF / GPS location metadata.
 * Falls back to binary metadata stripping in headless/jsdom environments where Canvas image decoding is unavailable.
 */
export async function stripImageMetadata(
  bytes: Uint8Array,
  mimeType: "image/jpeg" | "image/png",
): Promise<Blob> {
  const safeCopy = new Uint8Array(bytes);
  const rawBlob = new Blob([safeCopy], { type: mimeType });

  if (
    typeof document !== "undefined" &&
    typeof createImageBitmap === "function" &&
    typeof HTMLCanvasElement !== "undefined"
  ) {
    try {
      const bitmap = await createImageBitmap(rawBlob);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const encoded = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), mimeType, 0.92),
        );
        if (encoded && encoded.size > 0) return encoded;
      } else {
        bitmap.close();
      }
    } catch {
      // Fall back to binary metadata stripping below
    }
  }

  const stripped =
    mimeType === "image/jpeg" ? stripJpegMetadataBytes(safeCopy) : stripPngMetadataBytes(safeCopy);
  return new Blob([new Uint8Array(stripped)], { type: mimeType });
}

export function isQuotaError(error: unknown): boolean {
  if (!error) return false;
  if (typeof DOMException !== "undefined" && error instanceof DOMException) {
    return (
      error.name === "QuotaExceededError" ||
      error.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      error.code === 22
    );
  }
  if (error instanceof Error) {
    return error.name === "QuotaExceededError" || /quota/i.test(error.message);
  }
  return false;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
