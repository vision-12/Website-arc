import 'server-only';
import { z } from 'zod';
import { CacheTags } from '@/lib/cache/tags';
import { normalizeDoc, toPlainText } from '@/lib/rich-text/doc';
import type { ContentModule } from '@/features/content/lifecycle';
import { PageFields } from './schema';

function fieldError(path: string, message: string): never {
  throw new z.ZodError([{ code: 'custom', path: [path], message, input: undefined }]);
}

/** Pages as a content module (spec §4.1): how form data becomes a database patch, and what to refresh. */
export const pagesModule: ContentModule<typeof PageFields> = {
  table: 'pages',
  module: 'pages',
  noun: 'page',
  fields: PageFields,
  toPatch: (data) => {
    const patch: Record<string, unknown> = { ...data };
    if (data.body !== undefined) {
      const normalized = normalizeDoc(data.body);
      if (!normalized.ok) fieldError('body', normalized.reason);
      patch.body = normalized.doc;
      patch.body_text = toPlainText(normalized.doc);
    }
    if (data.excerpt !== undefined) patch.excerpt = data.excerpt?.trim() || null;
    if (data.seo !== undefined) {
      // Empty strings mean "use the default": store them as absent.
      patch.seo = Object.fromEntries(
        Object.entries(data.seo).filter(([, v]) => v !== '' && v !== undefined && v !== false),
      );
    }
    return patch;
  },
  tags: (paths) => [
    CacheTags.pages,
    CacheTags.sitemap,
    CacheTags.redirects,
    ...paths.filter((p): p is string => !!p).map((p) => CacheTags.page(p)),
  ],
};
