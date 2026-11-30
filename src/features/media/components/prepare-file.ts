'use client';
import { MAX_IMAGE_EDGE, MEDIA_MIME_TYPES, type MediaMime } from '../schema';

const HEIC = /\.(heic|heif)$/i;
/** Photos at or under this size and edge are uploaded as they are (no quality loss). */
const KEEP_BELOW_BYTES = 4 * 1024 * 1024;

export function isHeic(file: File): boolean {
  return file.type === 'image/heic' || file.type === 'image/heif' || HEIC.test(file.name);
}

/** The type we upload as. Browsers leave `type` empty for some files; fall back to the extension. */
export function mimeOf(file: File): MediaMime | null {
  if ((MEDIA_MIME_TYPES as readonly string[]).includes(file.type)) return file.type as MediaMime;
  const ext = file.name.split('.').pop()?.toLowerCase();
  const byExt: Record<string, MediaMime> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    avif: 'image/avif',
    gif: 'image/gif',
    pdf: 'application/pdf',
  };
  return ext ? (byExt[ext] ?? null) : null;
}

async function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('encode'))), type, 0.86),
  );
}

/**
 * Gets a photo ready for upload in the browser (spec §4.2, MP §13): iPhone HEIC photos become JPEG
 * (converter loaded only when needed), and large photos are scaled to a 2,560 px long edge so
 * uploads stay small on school connections. The server still checks and re-encodes everything.
 */
export async function prepareFile(file: File): Promise<File> {
  let current = file;
  if (isHeic(current)) {
    const { heicTo } = await import('heic-to/csp');
    const jpeg = await heicTo({ blob: current, type: 'image/jpeg', quality: 0.9 });
    current = new File([jpeg], current.name.replace(HEIC, '.jpg'), { type: 'image/jpeg' });
  }
  const mime = mimeOf(current);
  if (!mime || mime === 'application/pdf' || mime === 'image/gif') return current;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(current, { imageOrientation: 'from-image' });
  } catch {
    return current; // the server will report what's wrong with it
  }
  const longEdge = Math.max(bitmap.width, bitmap.height);
  if (longEdge <= MAX_IMAGE_EDGE && current.size <= KEEP_BELOW_BYTES) {
    bitmap.close();
    return current;
  }
  const scale = Math.min(1, MAX_IMAGE_EDGE / longEdge);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) return current;
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const type = mime === 'image/png' ? 'image/png' : 'image/jpeg';
  const blob = await toBlob(canvas, type);
  const name = type === 'image/jpeg' ? current.name.replace(/\.[^.]+$/, '.jpg') : current.name;
  return new File([blob], name, { type });
}
