import { timingSafeEqual } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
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

const Published = z.array(
  z.object({ table: z.string(), id: z.uuid(), path: z.string().nullable() }),
);

/** Cache tags for each content table published by the job. Later modules add theirs. */
const TABLE_TAGS: Record<string, string[]> = {
  pages: [CacheTags.pages, CacheTags.sitemap, CacheTags.redirects],
};

export async function GET(request: NextRequest) {
  if (!authorised(request)) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });

  let data: z.infer<typeof Published>;
  try {
    const result = await createAdminClient().rpc('publish_due');
    if (result.error) throw new Error(`publish_due ${result.error.code}`);
    data = Published.parse(result.data);
  } catch (error) {
    // Logged without detail that could carry data; the next run (five minutes) tries again.
    console.error('cron/publish failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }

  const tags = new Set<string>();
  for (const row of data) {
    for (const tag of TABLE_TAGS[row.table] ?? []) tags.add(tag);
    if (row.table === 'pages' && row.path) tags.add(CacheTags.page(row.path));
  }
  for (const tag of tags) revalidateTag(tag, 'max');

  return NextResponse.json(
    { published: data.length },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
