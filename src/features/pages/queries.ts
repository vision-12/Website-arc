import 'server-only';
import { getSiteSettings } from '@/features/cms/settings/queries';
import type { ContentStatus, WorkingCopyInfo } from '@/features/content/types';
import { getMediaThumbs, type MediaThumb } from '@/features/media/queries';
import { can, type Access } from '@/lib/auth/access';
import { collectMediaIds } from '@/lib/rich-text/doc';
import { createClient } from '@/lib/supabase/server';
import { PageFields } from './schema';

export interface PageTreeRow {
  id: string;
  parentId: string | null;
  title: string;
  path: string;
  status: ContentStatus;
  publishAt: string | null;
  navOrder: number;
  showInNav: boolean;
  isSystem: boolean;
  version: number;
  updatedAt: string;
  hasChanges: boolean;
  changesSubmitted: boolean;
}

/** All pages not in Trash, for the tree (admin; RLS: pages.view). */
export async function listPages(): Promise<PageTreeRow[]> {
  const supabase = await createClient();
  const [{ data, error }, { data: drafts }] = await Promise.all([
    supabase
      .from('pages')
      .select(
        'id, parent_id, title, path, status, publish_at, nav_order, show_in_nav, system_key, version, updated_at',
      )
      .is('deleted_at', null)
      .order('nav_order')
      .order('title'),
    supabase.from('content_drafts').select('entity_id, submitted_at').eq('entity_type', 'pages'),
  ]);
  if (error) throw error;
  const changes = new Map((drafts ?? []).map((d) => [d.entity_id, d.submitted_at]));
  return data.map((row) => ({
    id: row.id,
    parentId: row.parent_id,
    title: row.title,
    path: row.path,
    status: row.status,
    publishAt: row.publish_at,
    navOrder: row.nav_order,
    showInNav: row.show_in_nav,
    isSystem: row.system_key !== null,
    version: row.version,
    updatedAt: row.updated_at,
    hasChanges: changes.has(row.id),
    changesSubmitted: !!changes.get(row.id),
  }));
}

export interface PageEditorData {
  page: {
    id: string;
    parentId: string | null;
    path: string;
    status: ContentStatus;
    publishAt: string | null;
    publishedAt: string | null;
    version: number;
    updatedAt: string;
    updatedByName: string | null;
    isSystem: boolean;
    hasChildren: boolean;
  };
  /** The saved row's editable fields. */
  saved: PageFields;
  workingCopy: WorkingCopyInfo<PageFields> | null;
  media: Record<string, MediaThumb>;
  parents: { id: string; title: string; path: string; depth: number }[];
  approvalOn: boolean;
  can: {
    edit: boolean;
    publish: boolean;
    approve: boolean;
    delete: boolean;
    create: boolean;
    mediaCreate: boolean;
  };
}

export async function getPageForEditor(id: string, access: Access): Promise<PageEditorData | null> {
  const supabase = await createClient();
  const { data: row, error } = await supabase
    .from('pages')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw error;
  if (!row) return null;

  const [{ data: draft }, { data: all }, { settings }] = await Promise.all([
    supabase
      .from('content_drafts')
      .select('data, base_version, updated_by, updated_at, submitted_at')
      .eq('entity_type', 'pages')
      .eq('entity_id', id)
      .maybeSingle(),
    supabase
      .from('pages')
      .select('id, parent_id, title, path')
      .is('deleted_at', null)
      .order('path'),
    getSiteSettings(),
  ]);

  const saved = PageFields.parse({
    title: row.title,
    slug: row.slug,
    body: row.body,
    excerpt: row.excerpt,
    layout: row.layout,
    show_in_nav: row.show_in_nav,
    seo: row.seo,
    cover_media_id: row.cover_media_id,
  });
  const draftData = draft ? PageFields.partial().safeParse(draft.data) : null;

  const nameIds = [row.updated_by, draft?.updated_by].filter((v): v is string => !!v);
  const { data: names } = nameIds.length
    ? await supabase.rpc('profile_names', { p_ids: nameIds })
    : { data: [] as { id: string; full_name: string }[] };
  const nameOf = (uid: string | null) => names?.find((n) => n.id === uid)?.full_name ?? null;

  // A page can move under any page that isn't itself or below it, as long as the result stays within
  // three levels (the database enforces this too).
  const pages = all ?? [];
  const depthOf = (path: string) => path.split('/').filter(Boolean).length;
  const subtreeDepth = Math.max(
    ...pages
      .filter((p) => p.path === row.path || p.path.startsWith(`${row.path}/`))
      .map((p) => depthOf(p.path) - depthOf(row.path) + 1),
    1,
  );
  const parents = pages
    .filter((p) => p.id !== id && !p.path.startsWith(`${row.path}/`))
    .filter((p) => depthOf(p.path) + subtreeDepth <= 3)
    .map((p) => ({ id: p.id, title: p.title, path: p.path, depth: depthOf(p.path) }));

  const mediaIds = [
    ...collectMediaIds(saved.body),
    ...(saved.cover_media_id ? [saved.cover_media_id] : []),
    ...(saved.seo.ogImageMediaId ? [saved.seo.ogImageMediaId] : []),
    ...(draftData?.success ? collectMediaIds(draftData.data.body) : []),
    ...(draftData?.success && draftData.data.cover_media_id ? [draftData.data.cover_media_id] : []),
  ];

  return {
    page: {
      id: row.id,
      parentId: row.parent_id,
      path: row.path,
      status: row.status,
      publishAt: row.publish_at,
      publishedAt: row.published_at,
      version: row.version,
      updatedAt: row.updated_at,
      updatedByName: nameOf(row.updated_by),
      isSystem: row.system_key !== null,
      hasChildren: pages.some((p) => p.parent_id === row.id),
    },
    saved,
    workingCopy:
      draft && draftData?.success
        ? {
            data: draftData.data,
            baseVersion: draft.base_version,
            updatedAt: draft.updated_at,
            updatedBy: draft.updated_by,
            updatedByName: nameOf(draft.updated_by),
            submittedAt: draft.submitted_at,
          }
        : null,
    media: await getMediaThumbs(mediaIds),
    parents,
    approvalOn: settings.features.contentApproval,
    can: {
      edit: can(access, 'pages.edit'),
      publish: can(access, settings.features.contentApproval ? 'pages.approve' : 'pages.publish'),
      approve: can(access, 'pages.approve'),
      delete: can(access, 'pages.delete'),
      create: can(access, 'pages.create'),
      mediaCreate: can(access, 'media.create'),
    },
  };
}

export interface PagePreviewData {
  id: string;
  title: string;
  path: string;
  status: ContentStatus;
  layout: PageFields['layout'];
  body: PageFields['body'];
  coverMediaId: string | null;
  withChanges: boolean;
}

/**
 * What the page will look like: the saved row with the working copy applied (spec §4.1 Preview).
 * Signed-in staff with pages.view only (RLS); approvers see editors' working copies too.
 */
export async function getPageForPreview(id: string): Promise<PagePreviewData | null> {
  const supabase = await createClient();
  const [{ data: row }, { data: draft }] = await Promise.all([
    supabase
      .from('pages')
      .select(
        'id, title, slug, body, excerpt, layout, show_in_nav, seo, cover_media_id, path, status',
      )
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle(),
    supabase
      .from('content_drafts')
      .select('data')
      .eq('entity_type', 'pages')
      .eq('entity_id', id)
      .maybeSingle(),
  ]);
  if (!row) return null;
  const changes = draft ? PageFields.partial().safeParse(draft.data) : null;
  const merged = { ...row, ...(changes?.success ? changes.data : {}) };
  return {
    id: row.id,
    title: merged.title ?? row.title,
    path: row.path,
    status: row.status,
    layout: merged.layout ?? row.layout,
    body: PageFields.shape.body.safeParse(merged.body).data ?? { type: 'doc', content: [] },
    coverMediaId: merged.cover_media_id ?? null,
    withChanges: !!changes?.success,
  };
}
