import 'server-only';
import type { Route } from 'next';
import { publicObjectUrl } from '@/lib/storage/public-url';
import { createClient, type TypedClient } from '@/lib/supabase/server';
import type { MediaListQuery } from './schema';

export interface MediaThumb {
  id: string;
  kind: 'image' | 'document';
  url: string;
  alt: string;
  width: number | null;
  height: number | null;
  filename: string;
}

export interface MediaItem extends MediaThumb {
  caption: string;
  mime: string;
  sizeBytes: number;
  version: number;
  createdAt: string;
  replacedAt: string | null;
  deletedAt: string | null;
}

export interface MediaUsage {
  entityType: string;
  entityId: string;
  field: string;
  title: string;
  href: Route | null;
  inTrash: boolean;
}

const COLUMNS =
  'id, kind, bucket, path, width, height, alt_text, caption, original_filename, mime_type, size_bytes, version, created_at, replaced_at, deleted_at';

type Row = {
  id: string;
  kind: 'image' | 'document';
  bucket: string;
  path: string;
  width: number | null;
  height: number | null;
  alt_text: string | null;
  caption: string | null;
  original_filename: string | null;
  mime_type: string;
  size_bytes: number;
  version: number;
  created_at: string;
  replaced_at: string | null;
  deleted_at: string | null;
};

function toItem(row: Row): MediaItem {
  return {
    id: row.id,
    kind: row.kind,
    url: publicObjectUrl(row.bucket, row.path),
    alt: row.alt_text ?? '',
    width: row.width,
    height: row.height,
    filename: row.original_filename ?? 'file',
    caption: row.caption ?? '',
    mime: row.mime_type,
    sizeBytes: row.size_bytes,
    version: row.version,
    createdAt: row.created_at,
    replacedAt: row.replaced_at,
    deletedAt: row.deleted_at,
  };
}

/** Thumbnails for ids referenced by an editor (admin; checked uploads only). */
export async function getMediaThumbs(ids: readonly string[]): Promise<Record<string, MediaThumb>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return {};
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('media_assets')
    .select(COLUMNS)
    .in('id', unique)
    .not('confirmed_at', 'is', null);
  if (error) throw error;
  return Object.fromEntries(data.map((row) => [row.id, toItem(row)]));
}

export const MEDIA_PAGE_SIZE = 24;

/** PostgREST filter values can't contain these; search ignores them. */
const searchable = (q: string) => q.replace(/[%_,()*\\:.]/g, ' ').trim();

export async function listMedia(
  query: MediaListQuery,
): Promise<{ items: MediaItem[]; total: number; page: number; pages: number }> {
  const supabase = await createClient();
  let request = supabase
    .from('media_assets')
    .select(COLUMNS, { count: 'exact' })
    .is('deleted_at', null)
    .not('confirmed_at', 'is', null)
    .order('created_at', { ascending: false });
  if (query.kind) request = request.eq('kind', query.kind);
  if (query.missingAlt) request = request.eq('kind', 'image').or('alt_text.is.null,alt_text.eq.');
  const q = query.q ? searchable(query.q) : '';
  if (q)
    request = request.or(
      `original_filename.ilike.*${q}*,alt_text.ilike.*${q}*,caption.ilike.*${q}*`,
    );
  const from = (query.page - 1) * MEDIA_PAGE_SIZE;
  const { data, count, error } = await request.range(from, from + MEDIA_PAGE_SIZE - 1);
  if (error) throw error;
  const total = count ?? 0;
  return {
    items: data.map(toItem),
    total,
    page: query.page,
    pages: Math.max(1, Math.ceil(total / MEDIA_PAGE_SIZE)),
  };
}

export async function countMissingAlt(): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from('media_assets')
    .select('id', { count: 'exact', head: true })
    .is('deleted_at', null)
    .not('confirmed_at', 'is', null)
    .eq('kind', 'image')
    .or('alt_text.is.null,alt_text.eq.');
  return count ?? 0;
}

export async function getMediaItem(id: string): Promise<MediaItem | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('media_assets')
    .select(COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data ? toItem(data) : null;
}

const FIELD_LABELS: Record<string, string> = {
  cover: 'cover photo',
  body: 'in the text',
  seo: 'sharing image',
};

/** Where a file is used, with links (spec §4.2 MEDIA_IN_USE "lists usages with links"). */
export async function getMediaUsages(supabase: TypedClient, id: string): Promise<MediaUsage[]> {
  const { data, error } = await supabase
    .from('media_usages')
    .select('entity_type, entity_id, field')
    .eq('media_id', id);
  if (error) throw error;
  const pageIds = data.filter((u) => u.entity_type === 'pages').map((u) => u.entity_id);
  const { data: pages } = pageIds.length
    ? await supabase.from('pages').select('id, title, deleted_at').in('id', pageIds)
    : { data: [] as { id: string; title: string; deleted_at: string | null }[] };
  return data.map((usage) => {
    const page = pages?.find((p) => p.id === usage.entity_id);
    return {
      entityType: usage.entity_type,
      entityId: usage.entity_id,
      field: FIELD_LABELS[usage.field] ?? usage.field,
      title: page?.title ?? usage.entity_type,
      href: page ? (`/admin/pages/${page.id}` as Route) : null,
      inTrash: !!page?.deleted_at,
    };
  });
}
