'use server';
import 'server-only';
import { randomUUID } from 'node:crypto';
import { updateTag } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/lib/actions/define';
import { logActivity } from '@/lib/audit/log';
import { CacheTags } from '@/lib/cache/tags';
import { mintTicket } from '@/lib/security/ticket';
import { publicObjectUrl } from '@/lib/storage/public-url';
import { createClient, type TypedClient } from '@/lib/supabase/server';
import { processImage } from './process';
import { getMediaUsages, listMedia, type MediaUsage } from './queries';
import {
  cleanFilename,
  ConfirmReplaceInput,
  ConfirmUploadInput,
  EXTENSION,
  isImageMime,
  MAX_UPLOAD_BYTES,
  MediaListQuery,
  RequestReplaceInput,
  RequestUploadInput,
  UpdateMediaInput,
  type MediaMime,
} from './schema';
import { sniffUpload } from './validate';

const BUCKET = 'media';

function rejected(reason: string): never {
  // UPLOAD_REJECTED, with the specific reason as a field error the uploader shows next to the file.
  throw new z.ZodError([{ code: 'custom', path: ['file'], message: reason, input: undefined }]);
}

/** Cache tags of the pages that show a file, so replacing or re-describing it updates them. */
async function refreshOwners(supabase: TypedClient, id: string): Promise<void> {
  updateTag(CacheTags.media(id));
  const usages = await getMediaUsages(supabase, id);
  if (usages.some((u) => u.entityType === 'pages')) updateTag(CacheTags.pages);
}

async function download(supabase: TypedClient, path: string): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error) rejected('The upload didn’t arrive. Please try again.');
  if (data.size > MAX_UPLOAD_BYTES) rejected('Files can be up to 20 MB.');
  return new Uint8Array(await data.arrayBuffer());
}

/**
 * Checks and processes an uploaded object, writes the result back to `path`, and returns the facts
 * confirm_media_asset() records. Throws a field error for anything that isn't a clean photo or PDF.
 */
async function checkAndProcess(supabase: TypedClient, path: string, declared: MediaMime) {
  const bytes = await download(supabase, path);
  const sniffed = await sniffUpload(bytes, declared);
  if (!sniffed.ok) rejected(sniffed.reason);
  if (!isImageMime(sniffed.mime)) {
    return {
      mimeType: sniffed.mime,
      sizeBytes: bytes.byteLength,
      width: null,
      height: null,
      lqip: null,
      blurhash: null,
    };
  }
  let image;
  try {
    image = await processImage(bytes, sniffed.mime);
  } catch {
    rejected('This photo couldn’t be read. Try saving it again as a JPG.');
  }
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, image.bytes, { upsert: true, contentType: image.mime, cacheControl: '31536000' });
  if (error) throw error;
  return {
    mimeType: image.mime,
    sizeBytes: image.bytes.byteLength,
    width: image.width,
    height: image.height,
    lqip: image.lqip,
    blurhash: image.blurhash,
  };
}

/** Records the server's checks through the ticket-gated RPC (spec D5; migration …cms_core). */
async function confirm(supabase: TypedClient, facts: Record<string, unknown>) {
  const payload = JSON.stringify(facts);
  const { data, error } = await supabase.rpc('confirm_media_asset', {
    p_payload: payload,
    p_ticket: { ...mintTicket('media.confirm', payload, '') },
  });
  if (error) throw error;
  return z
    .object({ id: z.uuid(), path: z.string(), version: z.number(), oldPath: z.string().nullable() })
    .parse(data);
}

/** Step 1: a row for the new file and a one-off upload URL (the browser uploads straight to Storage). */
export const requestMediaUpload = defineAction({
  input: RequestUploadInput,
  permission: 'media.create',
  handler: async ({ filename, mime, size }, { access }) => {
    const supabase = await createClient();
    const id = randomUUID();
    const path = `${id}/${randomUUID()}.${EXTENSION[mime]}`;
    const { error } = await supabase.from('media_assets').insert({
      id,
      kind: isImageMime(mime) ? 'image' : 'document',
      bucket: BUCKET,
      path,
      original_filename: cleanFilename(filename),
      mime_type: mime,
      size_bytes: size,
      uploaded_by: access.userId,
    });
    if (error) throw error;
    const { data, error: urlError } = await supabase.storage
      .from(BUCKET)
      .createSignedUploadUrl(path);
    if (urlError) throw urlError;
    return { assetId: id, path, token: data.token };
  },
});

/** Step 2: check, clean and record the upload; anything that fails the checks is removed. */
export const confirmMediaUpload = defineAction({
  input: ConfirmUploadInput,
  permission: 'media.create',
  handler: async ({ assetId, altText }, { access }) => {
    const supabase = await createClient();
    const { data: asset, error } = await supabase
      .from('media_assets')
      .select('id, path, mime_type, original_filename, confirmed_at, uploaded_by')
      .eq('id', assetId)
      .maybeSingle();
    if (error) throw error;
    if (!asset || asset.confirmed_at || asset.uploaded_by !== access.userId) {
      throw Object.assign(new Error('NOT_FOUND'), { code: 'P0002', message: 'NOT_FOUND' });
    }
    try {
      const facts = await checkAndProcess(supabase, asset.path, asset.mime_type as MediaMime);
      await confirm(supabase, { id: asset.id, path: asset.path, ...facts });
    } catch (e) {
      await supabase.storage.from(BUCKET).remove([asset.path]);
      await supabase.from('media_assets').delete().eq('id', asset.id).is('confirmed_at', null);
      throw e;
    }
    if (altText) {
      const { data: row } = await supabase
        .from('media_assets')
        .select('version')
        .eq('id', assetId)
        .single();
      if (row)
        await supabase
          .from('media_assets')
          .update({ alt_text: altText })
          .eq('id', assetId)
          .eq('version', row.version);
    }
    await logActivity(supabase, {
      action: 'media.upload',
      entityType: 'media_assets',
      entityId: assetId,
      summary: `Uploaded “${asset.original_filename ?? 'file'}”`,
    });
    const { data: item, error: readError } = await supabase
      .from('media_assets')
      .select('id, kind, path, width, height, alt_text, version')
      .eq('id', assetId)
      .single();
    if (readError) throw readError;
    return { ...item, url: publicObjectUrl(BUCKET, item.path) };
  },
});

/** Removes an upload that was abandoned before it was checked (e.g. the browser upload failed). */
export const discardMediaUpload = defineAction({
  input: z.object({ assetId: z.uuid() }),
  permission: 'media.create',
  handler: async ({ assetId }, { access }) => {
    const supabase = await createClient();
    const { data: asset } = await supabase
      .from('media_assets')
      .select('path, confirmed_at, uploaded_by')
      .eq('id', assetId)
      .maybeSingle();
    if (!asset || asset.confirmed_at || asset.uploaded_by !== access.userId)
      return { discarded: false };
    await supabase.storage.from(BUCKET).remove([asset.path]);
    await supabase.from('media_assets').delete().eq('id', assetId).is('confirmed_at', null);
    return { discarded: true };
  },
});

export const updateMediaDetails = defineAction({
  input: UpdateMediaInput,
  permission: 'media.edit',
  handler: async ({ id, version, altText, caption }) => {
    const supabase = await createClient();
    const { data: before } = await supabase
      .from('media_assets')
      .select('alt_text, caption, original_filename')
      .eq('id', id)
      .maybeSingle();
    const { data, error } = await supabase
      .from('media_assets')
      .update({ alt_text: altText || null, caption: caption || null })
      .eq('id', id)
      .eq('version', version)
      .select('version')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw Object.assign(new Error('CONFLICT'), { code: '40001', message: 'CONFLICT' });
    await logActivity(supabase, {
      action: 'media.update',
      entityType: 'media_assets',
      entityId: id,
      summary: `Updated the description of “${before?.original_filename ?? 'file'}”`,
      before: { alt_text: before?.alt_text ?? null, caption: before?.caption ?? null },
      after: { alt_text: altText || null, caption: caption || null },
    });
    await refreshOwners(supabase, id);
    return { version: data.version };
  },
});

/** Replace in place, step 1: a new object path under the same asset id (spec §4.2 media.replace). */
export const requestMediaReplace = defineAction({
  input: RequestReplaceInput,
  permission: 'media.edit',
  handler: async ({ id, mime }) => {
    const supabase = await createClient();
    const { data: asset } = await supabase
      .from('media_assets')
      .select('kind')
      .eq('id', id)
      .maybeSingle();
    if (!asset)
      throw Object.assign(new Error('NOT_FOUND'), { code: 'P0002', message: 'NOT_FOUND' });
    if ((asset.kind === 'image') !== isImageMime(mime)) {
      rejected(
        asset.kind === 'image'
          ? 'Replace a photo with another photo.'
          : 'Replace a PDF with another PDF.',
      );
    }
    const path = `${id}/${randomUUID()}.${EXTENSION[mime]}`;
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error) throw error;
    return { path, token: data.token };
  },
});

/** Replace in place, step 2: check the new file, switch the asset to it, remove the old object. */
export const confirmMediaReplace = defineAction({
  input: ConfirmReplaceInput,
  permission: 'media.edit',
  handler: async ({ id, version, path }) => {
    if (!path.startsWith(`${id}/`)) rejected('This upload doesn’t belong to this file.');
    const supabase = await createClient();
    const { data: asset } = await supabase
      .from('media_assets')
      .select('original_filename, mime_type')
      .eq('id', id)
      .maybeSingle();
    if (!asset)
      throw Object.assign(new Error('NOT_FOUND'), { code: 'P0002', message: 'NOT_FOUND' });
    const ext = path.split('.').pop() ?? '';
    const declared = (Object.entries(EXTENSION).find(([, e]) => e === ext)?.[0] ??
      asset.mime_type) as MediaMime;
    let result;
    try {
      const facts = await checkAndProcess(supabase, path, declared);
      result = await confirm(supabase, { id, path, baseVersion: version, ...facts });
    } catch (e) {
      await supabase.storage.from(BUCKET).remove([path]);
      throw e;
    }
    if (result.oldPath) await supabase.storage.from(BUCKET).remove([result.oldPath]);
    await logActivity(supabase, {
      action: 'media.replace',
      entityType: 'media_assets',
      entityId: id,
      summary: `Replaced the file for “${asset.original_filename ?? 'file'}”`,
    });
    await refreshOwners(supabase, id);
    return { version: result.version, url: publicObjectUrl(BUCKET, result.path) };
  },
});

/** The library grid and the editor's picker load pages of results through this (read-only). */
export const searchMedia = defineAction({
  input: MediaListQuery,
  permission: 'media.view',
  handler: (query) => listMedia(query),
});

export const listMediaUsages = defineAction({
  input: z.object({ id: z.uuid() }),
  permission: 'media.view',
  handler: async ({ id }): Promise<MediaUsage[]> => getMediaUsages(await createClient(), id),
});

export const trashMedia = defineAction({
  input: z.object({ id: z.uuid(), version: z.number().int().min(1) }),
  permission: 'media.delete',
  handler: async ({ id, version }) => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('media_assets')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id)
      .eq('version', version)
      .select('original_filename, version')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw Object.assign(new Error('CONFLICT'), { code: '40001', message: 'CONFLICT' });
    await logActivity(supabase, {
      action: 'media.trash',
      entityType: 'media_assets',
      entityId: id,
      summary: `Moved “${data.original_filename ?? 'file'}” to Trash`,
    });
    return { version: data.version };
  },
});

export const restoreMedia = defineAction({
  input: z.object({ id: z.uuid(), version: z.number().int().min(1) }),
  permission: 'media.delete',
  handler: async ({ id, version }) => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('media_assets')
      .update({ deleted_at: null, deleted_by: null })
      .eq('id', id)
      .eq('version', version)
      .select('original_filename, version')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw Object.assign(new Error('CONFLICT'), { code: '40001', message: 'CONFLICT' });
    await logActivity(supabase, {
      action: 'media.restore',
      entityType: 'media_assets',
      entityId: id,
      summary: `Restored “${data.original_filename ?? 'file'}” from Trash`,
    });
    updateTag(CacheTags.media(id));
    return { version: data.version };
  },
});

/** Permanent delete from Trash, with the stored file (spec §4.1 purge: storage cleanup). */
export const purgeMedia = defineAction({
  input: z.object({ id: z.uuid(), confirmTitle: z.string().trim().min(1).max(200) }),
  permission: 'trash.purge',
  handler: async ({ id, confirmTitle }) => {
    const supabase = await createClient();
    const { data: asset } = await supabase
      .from('media_assets')
      .select('path, original_filename, deleted_at')
      .eq('id', id)
      .maybeSingle();
    if (!asset?.deleted_at)
      throw Object.assign(new Error('NOT_FOUND'), { code: 'P0002', message: 'NOT_FOUND' });
    z.object({
      confirmTitle: z.literal((asset.original_filename ?? 'file').trim(), {
        error: 'Type the file name exactly as shown to confirm.',
      }),
    }).parse({ confirmTitle });
    const { data, error } = await supabase
      .from('media_assets')
      .delete()
      .eq('id', id)
      .not('deleted_at', 'is', null)
      .select('id');
    if (error) throw error;
    if (!data.length) throw Object.assign(new Error('FORBIDDEN'), { code: '42501' });
    await supabase.storage.from(BUCKET).remove([asset.path]);
    await logActivity(supabase, {
      action: 'media.purge',
      entityType: 'media_assets',
      entityId: id,
      summary: `Permanently deleted “${asset.original_filename ?? 'file'}”`,
    });
    return { purged: true };
  },
});
