import 'server-only';
import { cacheLife, cacheTag } from 'next/cache';
import { z } from 'zod';
import { CacheTags } from '@/lib/cache/tags';
import { t } from '@/lib/i18n/t';
import { TiptapDoc } from '@/lib/rich-text/schema';
import { createPublicClient } from '@/lib/supabase/server';
import type { Crumb } from '../../types';
import type { SectionLink } from '../ui/section-nav';

/**
 * Paths of published CMS pages, by id. RLS returns only what visitors may see, so links to draft,
 * scheduled or deleted pages resolve to nothing and are left out of menus.
 */
export async function getPagePaths(ids: readonly string[]): Promise<Record<string, string>> {
  'use cache';
  cacheLife('hours');
  cacheTag(CacheTags.pages);
  const unique = [...new Set(ids)].sort();
  if (unique.length === 0) return {};

  const { data, error } = await createPublicClient()
    .from('pages')
    .select('id, path')
    .in('id', unique);
  if (error) return {};
  return Object.fromEntries(data.map((row) => [row.id, row.path]));
}

const Seo = z
  .object({
    title: z.string().optional(),
    description: z.string().optional(),
    ogImageMediaId: z.uuid().optional(),
    noindex: z.boolean().optional(),
  })
  .catch({});

export interface PublishedPage {
  id: string;
  title: string;
  path: string;
  body: TiptapDoc;
  excerpt: string | null;
  layout: 'default' | 'wide' | 'with_sidebar';
  seo: z.infer<typeof Seo>;
  coverMediaId: string | null;
  publishedAt: string | null;
  updatedAt: string;
  breadcrumbs: Crumb[];
  /** The page's section (its top-level page and that page's listed sub-pages), for the side menu. */
  sectionLinks: SectionLink[];
}

/** "/about/history" → ["/about"] (the ancestors, nearest last). */
export function ancestorPaths(path: string): string[] {
  const parts = path.split('/').filter(Boolean);
  return parts.slice(0, -1).map((_, i) => `/${parts.slice(0, i + 1).join('/')}`);
}

/**
 * A published CMS page by its full path (spec §5.1), with what the template's page frame needs.
 * Cached by tag: publishing, hiding, moving or trashing a page expires `pages` and its path.
 * Reads through the anonymous client, so drafts and scheduled pages are never returned (RLS).
 */
export async function getPublishedPage(path: string): Promise<PublishedPage | null> {
  'use cache';
  cacheLife('hours');
  cacheTag(CacheTags.pages);
  cacheTag(CacheTags.page(path));

  const client = createPublicClient();
  const { data: row, error } = await client
    .from('pages')
    .select('id, title, path, body, excerpt, layout, seo, cover_media_id, published_at, updated_at')
    .eq('path', path)
    .maybeSingle();
  if (error || !row) return null;
  const body = TiptapDoc.safeParse(row.body);

  const ancestors = ancestorPaths(path);
  const root = `/${path.split('/').filter(Boolean)[0] ?? ''}`;
  const [{ data: parents }, { data: rootRow }] = await Promise.all([
    ancestors.length
      ? client.from('pages').select('title, path').in('path', ancestors)
      : Promise.resolve({ data: [] as { title: string; path: string }[] }),
    client.from('pages').select('id, title, path').eq('path', root).maybeSingle(),
  ]);
  const { data: listed } = rootRow
    ? await client
        .from('pages')
        .select('title, path')
        .eq('parent_id', rootRow.id)
        .eq('show_in_nav', true)
        .order('nav_order')
        .order('title')
    : { data: [] as { title: string; path: string }[] };

  const titleOf = new Map((parents ?? []).map((p) => [p.path, p.title]));
  const breadcrumbs: Crumb[] = [
    { label: t('site.home'), href: '/' },
    ...ancestors.flatMap((p) => {
      const label = titleOf.get(p);
      return label ? [{ label, href: p }] : [];
    }),
    { label: row.title },
  ];
  const sectionLinks: SectionLink[] = rootRow
    ? [rootRow, ...(listed ?? [])].map((p) => ({
        label: p.title,
        href: p.path,
        ...(p.path === path ? { current: true } : {}),
      }))
    : [];

  return {
    id: row.id,
    title: row.title,
    path: row.path,
    body: body.success ? body.data : { type: 'doc', content: [] },
    excerpt: row.excerpt,
    layout: row.layout,
    seo: Seo.parse(row.seo),
    coverMediaId: row.cover_media_id,
    publishedAt: row.published_at,
    updatedAt: row.updated_at,
    breadcrumbs,
    sectionLinks,
  };
}
