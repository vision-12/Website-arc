'use server';
import 'server-only';
import { updateTag } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/lib/actions/define';
import { logActivity } from '@/lib/audit/log';
import { CacheTags } from '@/lib/cache/tags';
import { createClient, type TypedClient } from '@/lib/supabase/server';
import { nextSlug, slugify } from '@/lib/text/slug';
import { contentActions } from '@/features/content/lifecycle';
import { pagesModule } from './module';
import { CreatePageInput, MovePageInput, RESERVED_ROOT_SLUGS } from './schema';

const page = contentActions(pagesModule);

export const autosavePage = defineAction(page.autosave);
export const discardPageChanges = defineAction(page.discardChanges);
export const savePage = defineAction(page.save);
export const publishPage = defineAction(page.publish);
export const unpublishPage = defineAction(page.unpublish);
export const submitPageForReview = defineAction(page.submit);
export const sendPageBack = defineAction(page.sendBack);
export const trashPage = defineAction(page.trash);
export const restorePage = defineAction(page.restore);
export const purgePage = defineAction(page.purge);
export const getLatestPage = defineAction(page.latest);

const isUniqueViolation = (error: { code?: string } | null) => error?.code === '23505';

/** Inserts a draft, numbering the slug if the address is taken. */
async function insertDraft(
  supabase: TypedClient,
  row: { title: string; slug: string; parent_id: string | null } & Record<string, unknown>,
): Promise<string> {
  const { data: last } = await supabase
    .from('pages')
    .select('nav_order')
    .is('deleted_at', null)
    .filter('parent_id', row.parent_id ? 'eq' : 'is', row.parent_id ?? null)
    .order('nav_order', { ascending: false })
    .limit(1)
    .maybeSingle();
  let slug = row.slug;
  for (let attempt = 0; attempt < 10; attempt++) {
    const { data, error } = await supabase
      .from('pages')
      .insert({ ...row, slug, status: 'draft', nav_order: (last?.nav_order ?? -1) + 1 })
      .select('id')
      .single();
    if (!error) return data.id;
    if (!isUniqueViolation(error)) throw error;
    slug = nextSlug(slug);
  }
  throw Object.assign(new Error('SLUG_TAKEN'), { code: '23505', message: '_slug_' });
}

export const createPage = defineAction({
  input: CreatePageInput,
  permission: 'pages.create',
  handler: async ({ title, parentId }) => {
    const supabase = await createClient();
    let slug = slugify(title);
    if (!parentId && (RESERVED_ROOT_SLUGS as readonly string[]).includes(slug))
      slug = `${slug}-page`;
    const id = await insertDraft(supabase, { title, slug, parent_id: parentId });
    await logActivity(supabase, {
      action: 'pages.create',
      entityType: 'pages',
      entityId: id,
      summary: `Created page “${title}”`,
    });
    return { id };
  },
});

export const duplicatePage = defineAction({
  input: z.object({ id: z.uuid() }),
  permission: 'pages.create',
  handler: async ({ id }) => {
    const supabase = await createClient();
    const { data: source, error } = await supabase
      .from('pages')
      .select('title, slug, body, body_text, excerpt, layout, seo, cover_media_id, parent_id')
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle();
    if (error) throw error;
    if (!source)
      throw Object.assign(new Error('NOT_FOUND'), { code: 'P0002', message: 'NOT_FOUND' });
    const title = `Copy of ${source.title}`.slice(0, 150);
    const newId = await insertDraft(supabase, {
      title,
      slug: slugify(`${source.slug}-copy`),
      parent_id: source.parent_id,
      excerpt: source.excerpt,
      layout: source.layout,
      seo: source.seo,
    });
    // Apply the content through save_content so media usages are recorded (and checked) too.
    const { error: saveError } = await supabase.rpc('save_content', {
      p_table: 'pages',
      p_id: newId,
      p_version: 1,
      p_patch: {
        body: source.body,
        body_text: source.body_text,
        cover_media_id: source.cover_media_id,
      },
    });
    if (saveError) throw saveError;
    await logActivity(supabase, {
      action: 'pages.duplicate',
      entityType: 'pages',
      entityId: newId,
      summary: `Duplicated page “${source.title}”`,
      metadata: { sourceId: id },
    });
    return { id: newId };
  },
});

/** Re-parent and/or reorder (keyboard buttons and drag both call this; spec §4.1 pages.move). */
export const movePage = defineAction({
  input: MovePageInput,
  permission: 'pages.edit',
  handler: async ({ id, version, parentId, position }) => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('move_page', {
      p_id: id,
      p_version: version,
      p_position: position,
      ...(parentId ? { p_parent_id: parentId } : {}),
    });
    if (error) throw error;
    const result = z
      .object({ id: z.uuid(), version: z.number(), path: z.string(), oldPath: z.string() })
      .parse(data);
    await logActivity(supabase, {
      action: 'pages.move',
      entityType: 'pages',
      entityId: id,
      summary:
        result.path === result.oldPath
          ? 'Changed the order of pages'
          : `Moved a page from ${result.oldPath} to ${result.path}`,
      metadata: { parentId, position },
    });
    for (const tag of pagesModule.tags([result.path, result.oldPath])) updateTag(tag);
    updateTag(CacheTags.pages);
    return result;
  },
});
