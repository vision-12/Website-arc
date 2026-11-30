import { z } from 'zod';
import { TiptapDoc } from '@/lib/rich-text/schema';
import { SLUG_MAX, SLUG_PATTERN } from '@/lib/text/slug';

/**
 * Website pages (spec §1.4). Client-safe: the editor validates with the same schema the actions
 * use (CLAUDE.md "Zod schemas shared client/server"). Keys are database column names.
 */

/** First path segments that belong to built-in sections (mirrors private.page_path_maintain). */
export const RESERVED_ROOT_SLUGS = [
  'search',
  'admin',
  'api',
  'preview',
  'login',
  'news',
  'events',
  'gallery',
  'staff',
  'resources',
  'contact',
  'admissions',
  'academics',
  'legal',
  'about',
  'theme-css',
  'mfa',
] as const;

export const PAGE_LAYOUTS = ['default', 'wide', 'with_sidebar'] as const;
export type PageLayout = (typeof PAGE_LAYOUTS)[number];

export const PageSeo = z
  .object({
    title: z.string().trim().max(70, 'Keep the search title under 70 characters.').optional(),
    description: z
      .string()
      .trim()
      .max(160, 'Keep the search description under 160 characters.')
      .optional(),
    ogImageMediaId: z.uuid().optional(),
    noindex: z.boolean().optional(),
  })
  .strict();
export type PageSeo = z.infer<typeof PageSeo>;

export const PageSlug = z
  .string()
  .trim()
  .min(1, 'Give the page a web address.')
  .max(SLUG_MAX, 'Keep the web address under 120 characters.')
  .regex(SLUG_PATTERN, 'Use lowercase letters, numbers and single hyphens only, e.g. school-fees.');

export const PageFields = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Give the page a title of at least 2 characters.')
    .max(150, 'Keep the title under 150 characters.'),
  slug: PageSlug,
  body: TiptapDoc,
  excerpt: z.string().trim().max(300, 'Keep the summary under 300 characters.').nullable(),
  layout: z.enum(PAGE_LAYOUTS),
  show_in_nav: z.boolean(),
  seo: PageSeo,
  cover_media_id: z.uuid().nullable(),
});
export type PageFields = z.infer<typeof PageFields>;

export const CreatePageInput = z.object({
  title: PageFields.shape.title,
  parentId: z.uuid().nullable(),
});

export const MovePageInput = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  parentId: z.uuid().nullable(),
  position: z.number().int().min(0).max(500),
});

/** Plain-language layout names for the editor. */
export const LAYOUT_LABELS: Record<PageLayout, string> = {
  default: 'Standard',
  wide: 'Wide (for tables and photos)',
  with_sidebar: 'With a side menu of related pages',
};
