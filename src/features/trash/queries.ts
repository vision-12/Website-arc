import 'server-only';
import { can, type Access } from '@/lib/auth/access';
import { createClient } from '@/lib/supabase/server';

export interface TrashItem {
  kind: 'page' | 'media';
  id: string;
  title: string;
  detail: string;
  version: number;
  deletedAt: string;
  deletedByName: string | null;
  daysLeft: number;
}

const DAY_MS = 24 * 3600_000;
const DEFAULT_TRASH_DAYS = 30;

/** Days items stay in Trash (spec §1.3 retention.trashDays; 30 until Settings sets it, Phase 13). */
async function trashDays(access: Access): Promise<number> {
  if (!can(access, 'settings.view')) return DEFAULT_TRASH_DAYS;
  const supabase = await createClient();
  const { data } = await supabase
    .from('site_settings_private')
    .select('data')
    .eq('id', 1)
    .maybeSingle();
  const value = (data?.data as { retention?: { trashDays?: unknown } } | null)?.retention
    ?.trashDays;
  return typeof value === 'number' && value >= 1 && value <= 365 ? value : DEFAULT_TRASH_DAYS;
}

/**
 * Everything the user may restore (spec §5.4 /admin/trash): each module's trashed items, shown
 * only to holders of that module's .delete permission (or trash.purge).
 */
export async function listTrash(access: Access): Promise<{ items: TrashItem[]; days: number }> {
  const supabase = await createClient();
  const purge = can(access, 'trash.purge');
  const [days, pages, media] = await Promise.all([
    trashDays(access),
    can(access, 'pages.delete') || purge
      ? supabase
          .from('pages')
          .select('id, title, path, version, deleted_at, deleted_by')
          .not('deleted_at', 'is', null)
          .order('deleted_at', { ascending: false })
          .limit(200)
      : Promise.resolve({ data: [] }),
    can(access, 'media.delete') || purge
      ? supabase
          .from('media_assets')
          .select('id, original_filename, kind, version, deleted_at, deleted_by')
          .not('deleted_at', 'is', null)
          .order('deleted_at', { ascending: false })
          .limit(200)
      : Promise.resolve({ data: [] }),
  ]);

  const people = [...(pages.data ?? []), ...(media.data ?? [])]
    .map((row) => row.deleted_by)
    .filter((v): v is string => !!v);
  const { data: names } = people.length
    ? await supabase.rpc('profile_names', { p_ids: [...new Set(people)] })
    : { data: [] as { id: string; full_name: string }[] };
  const nameOf = (id: string | null) => names?.find((n) => n.id === id)?.full_name ?? null;
  const left = (deletedAt: string) =>
    Math.max(0, days - Math.floor((Date.now() - new Date(deletedAt).getTime()) / DAY_MS));

  const items: TrashItem[] = [
    ...(pages.data ?? []).map((row) => ({
      kind: 'page' as const,
      id: row.id,
      title: row.title,
      detail: `Page · ${row.path}`,
      version: row.version,
      deletedAt: row.deleted_at ?? '',
      deletedByName: nameOf(row.deleted_by),
      daysLeft: left(row.deleted_at ?? ''),
    })),
    ...(media.data ?? []).map((row) => ({
      kind: 'media' as const,
      id: row.id,
      title: row.original_filename ?? 'file',
      detail: row.kind === 'image' ? 'Photo' : 'PDF',
      version: row.version,
      deletedAt: row.deleted_at ?? '',
      deletedByName: nameOf(row.deleted_by),
      daysLeft: left(row.deleted_at ?? ''),
    })),
  ].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));

  return { items, days };
}
