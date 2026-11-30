import 'server-only';
import { fileTypeFromBuffer } from 'file-type';
import { isImageMime, MEDIA_MIME_TYPES, type MediaMime } from './schema';

export type SniffResult = { ok: true; mime: MediaMime } | { ok: false; reason: string };

/**
 * PDF names that run code, open other files or carry hidden content. Names may be written with
 * #xx escapes (/J#61vaScript), so names are decoded before comparing (spec §8.3 PDF fixture, Q13).
 */
const RISKY_PDF_NAMES = new Set([
  'JavaScript',
  'JS',
  'Launch',
  'EmbeddedFile',
  'EmbeddedFiles',
  'RichMedia',
  'XFA',
  'SubmitForm',
  'ImportData',
  'GoToR',
]);

export function pdfIsRisky(bytes: Uint8Array): boolean {
  const text = Buffer.from(bytes).toString('latin1');
  for (const [, raw = ''] of text.matchAll(/\/((?:[A-Za-z0-9._-]|#[0-9A-Fa-f]{2})+)/g)) {
    const name = raw.replace(/#([0-9A-Fa-f]{2})/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
    if (RISKY_PDF_NAMES.has(name)) return true;
  }
  return false;
}

/**
 * Identifies a file by its content (magic bytes), never by its name or the browser's claim
 * (spec §4.2). The content must match what the uploader declared, be on the allow-list and, for
 * PDFs, contain nothing that runs or launches anything.
 */
export async function sniffUpload(bytes: Uint8Array, declared: MediaMime): Promise<SniffResult> {
  const type = await fileTypeFromBuffer(bytes);
  if (!type || !(MEDIA_MIME_TYPES as readonly string[]).includes(type.mime)) {
    return { ok: false, reason: 'This file isn’t a photo or a PDF.' };
  }
  const mime = type.mime as MediaMime;
  if (mime !== declared && !(isImageMime(mime) && isImageMime(declared))) {
    return { ok: false, reason: 'This file’s content doesn’t match its type.' };
  }
  if (mime === 'application/pdf') {
    const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
    if (!head.startsWith('%PDF-')) return { ok: false, reason: 'This PDF couldn’t be checked.' };
    if (pdfIsRisky(bytes)) {
      return {
        ok: false,
        reason:
          'This PDF contains scripts or attachments. Save it again as a plain PDF and upload that.',
      };
    }
  }
  return { ok: true, mime };
}
