'use client';
import { useCallback, useState } from 'react';
import { createClient } from '@/lib/supabase/browser';
import {
  confirmMediaReplace,
  confirmMediaUpload,
  discardMediaUpload,
  requestMediaReplace,
  requestMediaUpload,
} from '../actions';
import { RequestUploadInput } from '../schema';
import { mimeOf, prepareFile } from './prepare-file';

export type UploadStage = 'preparing' | 'uploading' | 'checking' | 'done' | 'error';

export interface UploadItem {
  key: string;
  name: string;
  stage: UploadStage;
  error?: string;
  assetId?: string;
  needsDescription?: boolean;
}

export const STAGE_LABEL: Record<UploadStage, string> = {
  preparing: 'Preparing…',
  uploading: 'Uploading…',
  checking: 'Checking…',
  done: 'Uploaded',
  error: 'Not uploaded',
};

const firstFieldError = (error: { message: string; fieldErrors?: Record<string, string[]> }) =>
  Object.values(error.fieldErrors ?? {})[0]?.[0] ?? error.message;

/** Validates a prepared file with the action's own schema, so mistakes are reported at once. */
function check(
  file: File,
): { ok: true; mime: NonNullable<ReturnType<typeof mimeOf>> } | { ok: false; error: string } {
  const mime = mimeOf(file);
  const parsed = RequestUploadInput.safeParse({ filename: file.name, mime, size: file.size });
  if (!parsed.success || !mime) {
    return { ok: false, error: parsed.error?.issues[0]?.message ?? 'Upload a photo or a PDF.' };
  }
  return { ok: true, mime };
}

/**
 * Browser → Storage uploads through one-off signed URLs (CLAUDE.md: file bytes never pass through
 * a Function). Each file: prepare → request a URL → upload → the server checks and confirms it.
 */
export function useMediaUpload() {
  const [items, setItems] = useState<UploadItem[]>([]);

  const update = useCallback((key: string, patch: Partial<UploadItem>) => {
    setItems((list) => list.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }, []);

  const uploadOne = useCallback(
    async (original: File, altText?: string): Promise<string | null> => {
      const key = `${original.name}-${original.size}-${Math.random().toString(36).slice(2)}`;
      setItems((list) => [...list, { key, name: original.name, stage: 'preparing' }]);
      let assetId: string | undefined;
      try {
        const file = await prepareFile(original);
        const checked = check(file);
        if (!checked.ok) {
          update(key, { stage: 'error', error: checked.error });
          return null;
        }
        const requested = await requestMediaUpload({
          filename: original.name,
          mime: checked.mime,
          size: file.size,
        });
        if (!requested.ok) {
          update(key, { stage: 'error', error: firstFieldError(requested.error) });
          return null;
        }
        assetId = requested.data.assetId;
        update(key, { stage: 'uploading' });
        const { error } = await createClient()
          .storage.from('media')
          .uploadToSignedUrl(requested.data.path, requested.data.token, file, {
            contentType: checked.mime,
          });
        if (error) throw error;
        update(key, { stage: 'checking' });
        const confirmed = await confirmMediaUpload({ assetId, ...(altText ? { altText } : {}) });
        if (!confirmed.ok) {
          update(key, { stage: 'error', error: firstFieldError(confirmed.error) });
          return null;
        }
        update(key, {
          stage: 'done',
          assetId,
          needsDescription: confirmed.data.kind === 'image' && !confirmed.data.alt_text,
        });
        return assetId;
      } catch {
        if (assetId) void discardMediaUpload({ assetId });
        update(key, {
          stage: 'error',
          error: 'The upload stopped. Check your connection and try again.',
        });
        return null;
      }
    },
    [update],
  );

  const upload = useCallback(
    async (files: readonly File[], altText?: string): Promise<string[]> => {
      const ids: string[] = [];
      // One at a time: kinder to slow connections, and the queue shows steady progress.
      for (const file of files) {
        const id = await uploadOne(file, altText);
        if (id) ids.push(id);
      }
      return ids;
    },
    [uploadOne],
  );

  const clearFinished = useCallback(
    () => setItems((list) => list.filter((i) => i.stage !== 'done' && i.stage !== 'error')),
    [],
  );

  return { items, upload, clearFinished };
}

/** Replace a file in place (same id, so every page using it updates). */
export async function replaceMediaFile(
  id: string,
  version: number,
  original: File,
): Promise<{ ok: true; version: number; url: string } | { ok: false; error: string }> {
  try {
    const file = await prepareFile(original);
    const checked = check(file);
    if (!checked.ok) return { ok: false, error: checked.error };
    const requested = await requestMediaReplace({
      id,
      version,
      filename: original.name,
      mime: checked.mime,
      size: file.size,
    });
    if (!requested.ok) return { ok: false, error: firstFieldError(requested.error) };
    const { error } = await createClient()
      .storage.from('media')
      .uploadToSignedUrl(requested.data.path, requested.data.token, file, {
        contentType: checked.mime,
      });
    if (error)
      return { ok: false, error: 'The upload stopped. Check your connection and try again.' };
    const confirmed = await confirmMediaReplace({ id, version, path: requested.data.path });
    if (!confirmed.ok) return { ok: false, error: firstFieldError(confirmed.error) };
    return { ok: true, version: confirmed.data.version, url: confirmed.data.url };
  } catch {
    return { ok: false, error: 'The upload stopped. Check your connection and try again.' };
  }
}
