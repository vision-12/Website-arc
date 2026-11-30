import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import {
  adminClient,
  anonClient,
  createStaffUser,
  signedInClient,
} from '../../../../test/support/supabase';

// Route handlers call revalidateTag, which needs a Next request context; record the calls instead.
const revalidateTag = vi.fn();
vi.mock('next/cache', () => ({ revalidateTag, updateTag: vi.fn() }));

const slug = () => `int-${randomUUID().slice(0, 8)}`;
const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

describe('content lifecycle through save_content (spec §4.1, ADR-005)', () => {
  it('an editor drafts, autosaves, saves and publishes; visitors see only the published page', async () => {
    const editor = await createStaffUser('content_editor');
    const as = await signedInClient(editor);
    const s = slug();
    const { data: page, error } = await as
      .from('pages')
      .insert({ title: 'Integration page', slug: s })
      .select('id, version, status')
      .single();
    expect(error).toBeNull();
    expect(page).toMatchObject({ version: 1, status: 'draft' });

    const { data: autosaved } = await as.rpc('autosave_content', {
      p_table: 'pages',
      p_id: page!.id,
      p_base_version: 1,
      p_data: { title: 'Integration page, edited' },
    });
    expect(autosaved).toMatchObject({ written: true, otherEditor: null });
    const { data: anonDrafts } = await anonClient().from('content_drafts').select('entity_id');
    expect(anonDrafts ?? []).toEqual([]);

    const { data: saved, error: saveError } = await as.rpc('save_content', {
      p_table: 'pages',
      p_id: page!.id,
      p_version: 1,
      p_patch: { title: 'Integration page, edited', body: doc('Hello'), body_text: 'Hello' },
    });
    expect(saveError).toBeNull();
    expect(saved).toMatchObject({ version: 2, status: 'draft', path: `/${s}` });
    const { data: drafts } = await as
      .from('content_drafts')
      .select('entity_id')
      .eq('entity_id', page!.id);
    expect(drafts).toEqual([]);

    const visible = async () =>
      (await anonClient().from('pages').select('id').eq('path', `/${s}`)).data ?? [];
    expect(await visible()).toEqual([]);

    const { data: published } = await as.rpc('save_content', {
      p_table: 'pages',
      p_id: page!.id,
      p_version: 2,
      p_op: 'publish',
    });
    expect(published).toMatchObject({ version: 3, status: 'published' });
    expect(await visible()).toEqual([{ id: page!.id }]);

    const { error: stale } = await as.rpc('save_content', {
      p_table: 'pages',
      p_id: page!.id,
      p_version: 2,
      p_patch: { title: 'Too late' },
    });
    expect(stale).toMatchObject({ code: '40001', message: 'CONFLICT' });

    const { data: hidden } = await as.rpc('save_content', {
      p_table: 'pages',
      p_id: page!.id,
      p_version: 3,
      p_op: 'unpublish',
    });
    expect(hidden).toMatchObject({ status: 'draft' });
    expect(await visible()).toEqual([]);
  });

  it('refuses a photo without a description and leaves the page unchanged', async () => {
    const editor = await createStaffUser('content_editor');
    const as = await signedInClient(editor);
    const mediaId = randomUUID();
    await adminClient()
      .from('media_assets')
      .insert({
        id: mediaId,
        kind: 'image',
        bucket: 'media',
        path: `${mediaId}/${randomUUID()}.jpg`,
        mime_type: 'image/jpeg',
        size_bytes: 100,
        width: 10,
        height: 10,
      });
    const { data: page } = await as
      .from('pages')
      .insert({ title: 'Photo page', slug: slug() })
      .select('id')
      .single();
    const { error } = await as.rpc('save_content', {
      p_table: 'pages',
      p_id: page!.id,
      p_version: 1,
      p_patch: {
        title: 'Changed',
        body: { type: 'doc', content: [{ type: 'image', attrs: { mediaId } }] },
      },
    });
    expect(error).toMatchObject({ code: '23514', message: 'ALT_TEXT_REQUIRED' });
    const { data: after } = await as
      .from('pages')
      .select('title, version')
      .eq('id', page!.id)
      .single();
    expect(after).toEqual({ title: 'Photo page', version: 1 });
  });

  it('only a server ticket confirms an upload (media.confirm)', async () => {
    const { mintTicket } = await import('@/lib/security/ticket');
    const uploader = await createStaffUser('events_manager');
    const as = await signedInClient(uploader);
    const id = randomUUID();
    const path = `${id}/${randomUUID()}.jpg`;
    const { error: insertError } = await as.from('media_assets').insert({
      id,
      kind: 'image',
      bucket: 'media',
      path,
      mime_type: 'image/jpeg',
      size_bytes: 100,
      uploaded_by: uploader.id,
    });
    expect(insertError).toBeNull();
    const payload = JSON.stringify({
      id,
      path,
      mimeType: 'image/jpeg',
      sizeBytes: 90,
      width: 4,
      height: 3,
      lqip: null,
      blurhash: null,
    });

    const forged = await as.rpc('confirm_media_asset', {
      p_payload: payload,
      p_ticket: { issuedAt: String(Date.now()), ipHash: '', mac: '00' },
    });
    expect(forged.error).toMatchObject({ message: 'TICKET_INVALID' });

    const real = await as.rpc('confirm_media_asset', {
      p_payload: payload,
      p_ticket: { ...mintTicket('media.confirm', payload, '') },
    });
    expect(real.error).toBeNull();
    const { data: row } = await adminClient()
      .from('media_assets')
      .select('confirmed_at, width')
      .eq('id', id)
      .single();
    expect(row?.confirmed_at).not.toBeNull();
    expect(row?.width).toBe(4);
  });
});

describe('scheduled publishing route (spec §4.8)', () => {
  const call = (secret = process.env.CRON_SECRET) =>
    import('@/app/api/cron/publish/route').then(({ GET }) =>
      GET(
        new NextRequest('http://localhost/api/cron/publish', {
          headers: { authorization: `Bearer ${secret}` },
        }),
      ),
    );

  it('refuses callers without the secret', async () => {
    expect((await call('wrong')).status).toBe(401);
  });

  it('publishes due items, audits them as the system and refreshes their pages', async () => {
    const s = slug();
    const { data: page } = await adminClient()
      .from('pages')
      .insert({
        title: 'Due page',
        slug: s,
        status: 'scheduled',
        publish_at: new Date(Date.now() - 60_000).toISOString(),
      })
      .select('id')
      .single();
    const response = await call();
    expect(response.status).toBe(200);
    expect(((await response.json()) as { published: number }).published).toBeGreaterThanOrEqual(1);
    expect(revalidateTag).toHaveBeenCalledWith(`page:/${s}`, 'max');
    const { data: visible } = await anonClient().from('pages').select('id').eq('path', `/${s}`);
    expect(visible).toEqual([{ id: page!.id }]);
    const { data: log } = await adminClient()
      .from('activity_logs')
      .select('source, action')
      .eq('entity_id', page!.id);
    expect(log).toContainEqual({ source: 'cron', action: 'pages.publish' });
  });
});
