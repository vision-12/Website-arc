import { timingSafeEqual } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { NextResponse, type NextRequest } from 'next/server';
import { CacheTags } from '@/lib/cache/tags';
import { serverEnv } from '@/lib/env/server';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Scheduled publishing (spec §4.8): every five minutes, items whose time has come go live, are
 * audited as the system (publish_due), and their public caches are refreshed. Called by Vercel
 * Schedules (vercel.json) with CRON_SECRET; safe to call more than once (only due items change).
 */
function authorised(request: NextRequest): boolean {
  const header = request.headers.get('authorization') ?? '';
  const expected = `Bearer ${serverEnv().CRON_SECRET}`;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Cache tags for each content table published by the job. Later modules add theirs. */
const TABLE_TAGS: Record<string, string[]> = {
  pages: [CacheTags.pages, CacheTags.sitemap, CacheTags.redirects],
};

export async function GET(request: NextRequest) {
  if (!authorised(request)) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });

  const { data, error } = await createAdminClient().rpc('publish_due');
  if (error) {
    console.error('publish_due failed', error.code);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }

  const tags = new Set<string>();
  for (const row of data) {
    for (const tag of TABLE_TAGS[row.entity_table] ?? []) tags.add(tag);
    if (row.entity_table === 'pages' && row.path) tags.add(CacheTags.page(row.path));
  }
  for (const tag of tags) revalidateTag(tag, 'max');

  return NextResponse.json(
    { published: data.length },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
