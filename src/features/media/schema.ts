import { z } from 'zod';

/**
 * Media library (spec §1.3, §4.2). Client-safe: the uploader checks files with the same rules the
 * actions apply. Documents are PDF only (Q24, ADR-004 phase); SVG is not accepted (it can carry
 * script), so logos are uploaded as PNG.
 */
export const IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
] as const;
export const DOCUMENT_MIME_TYPES = ['application/pdf'] as const;
export const MEDIA_MIME_TYPES = [...IMAGE_MIME_TYPES, ...DOCUMENT_MIME_TYPES] as const;
export type MediaMime = (typeof MEDIA_MIME_TYPES)[number];

export const EXTENSION: Record<MediaMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
};

/** The bucket's limit (supabase/migrations/…_storage.sql). */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
/** Photos are resized in the browser to this long edge before upload (MP §13 cost guardrail). */
export const MAX_IMAGE_EDGE = 2560;

export const isImageMime = (mime: string): boolean =>
  (IMAGE_MIME_TYPES as readonly string[]).includes(mime);

export const AltText = z.string().trim().max(250, 'Keep the description under 250 characters.');
export const Caption = z.string().trim().max(500, 'Keep the caption under 500 characters.');

export const RequestUploadInput = z.object({
  filename: z.string().trim().min(1).max(200),
  mime: z.enum(MEDIA_MIME_TYPES, {
    error: 'Upload a photo (JPG, PNG, WebP, AVIF or GIF) or a PDF.',
  }),
  size: z.number().int().positive().max(MAX_UPLOAD_BYTES, 'Files can be up to 20 MB.'),
});

export const ConfirmUploadInput = z.object({
  assetId: z.uuid(),
  altText: AltText.optional(),
});

export const UpdateMediaInput = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  altText: AltText,
  caption: Caption,
});

export const RequestReplaceInput = RequestUploadInput.extend({
  id: z.uuid(),
  version: z.number().int().min(1),
});

export const ConfirmReplaceInput = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  path: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/),
});

export const MediaListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  kind: z.enum(['image', 'document']).optional(),
  missingAlt: z.boolean().optional(),
  page: z.number().int().min(1).max(1000).default(1),
});
export type MediaListQuery = z.infer<typeof MediaListQuery>;

/** Keeps the original name readable in the admin without letting it carry markup or paths. */
export function cleanFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  return (
    base
      .replace(/[\u0000-\u001f<>"'`]/g, '')
      .trim()
      .slice(0, 200) || 'file'
  );
}
