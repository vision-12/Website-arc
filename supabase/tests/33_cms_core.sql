-- Phase 4 CMS core: save/transition RPC, page moves, scheduled publishing, media confirmation.
-- Written before the migration (CLAUDE.md: security-critical logic is test-first).
begin;
select plan(57);

create temp table u on commit drop as select
  tests.create_user('sa4@example.test', 'super_admin') as sa,
  tests.create_user('ce4@example.test', 'content_editor') as ce,
  tests.create_user('ht4@example.test', 'headteacher') as ht,
  tests.create_user('ro4@example.test', 'read_only_staff') as ro,
  tests.create_user('em4@example.test', 'events_manager') as em;
grant select on u to authenticated, service_role;

-- Media fixtures (as the system): a described image, an undescribed one, and an unconfirmed upload.
insert into public.media_assets (id, kind, bucket, path, mime_type, size_bytes, width, height, alt_text) values
  ('a4000000-0000-4000-8000-000000000001', 'image', 'media', 'a4000000-0000-4000-8000-000000000001/a4000000-0000-4000-8000-0000000000f1.jpg', 'image/jpeg', 1000, 800, 600, 'A described photo'),
  ('a4000000-0000-4000-8000-000000000002', 'image', 'media', 'a4000000-0000-4000-8000-000000000002/a4000000-0000-4000-8000-0000000000f2.jpg', 'image/jpeg', 1000, 800, 600, null);
insert into public.media_assets (id, kind, bucket, path, mime_type, size_bytes, confirmed_at) values
  ('a4000000-0000-4000-8000-000000000003', 'image', 'media', 'a4000000-0000-4000-8000-000000000003/a4000000-0000-4000-8000-0000000000f3.jpg', 'image/jpeg', 1000, null);

insert into public.pages (id, title, slug, status) values ('b4000000-0000-4000-8000-000000000001', 'Alpha', 'alpha', 'draft');

-- Builds a server-style ticket (spec D5) with the database's own signing secret, as the app would.
create function pg_temp.ticket(p_purpose text, p_payload text) returns jsonb language sql as $$
  select jsonb_build_object('issuedAt', t, 'ipHash', '', 'mac', encode(extensions.hmac(
    p_purpose || '.' || encode(extensions.digest(p_payload, 'sha256'), 'hex') || '.' || t || '.',
    private.secret('form_signing_secret'), 'sha256'), 'hex'))
  from (select ((extract(epoch from clock_timestamp()) * 1000)::bigint)::text as t) s
$$;
create temp table tk on commit drop as select
  '{"id":"a4000000-0000-4000-8000-000000000003","path":"a4000000-0000-4000-8000-000000000003/a4000000-0000-4000-8000-0000000000f3.jpg","mimeType":"image/jpeg","sizeBytes":900,"width":640,"height":480,"lqip":null,"blurhash":null}'::text as payload;
alter table tk add column ticket jsonb;
update tk set ticket = pg_temp.ticket('media.confirm', payload);
grant select on tk to authenticated;

-- ── save_content: apply, concurrency, working copy, media usages ──────────────────────────────────
select tests.authenticate_as((select ce from u));
select lives_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000001', 1,
  '{"title":"Alpha two","body":{"type":"doc","content":[{"type":"image","attrs":{"mediaId":"a4000000-0000-4000-8000-000000000001"}}]}}')$$,
  'an editor saves a draft');
select is((select version from public.pages where id = 'b4000000-0000-4000-8000-000000000001'), 2, 'saving bumps the version');
select is((select title from public.pages where id = 'b4000000-0000-4000-8000-000000000001'), 'Alpha two', 'the patch is applied');
select is((select count(*)::int from public.media_usages where entity_type = 'pages'
  and entity_id = 'b4000000-0000-4000-8000-000000000001' and field = 'body'), 1, 'images in the body are recorded as usages');
select throws_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000001', 1, '{"title":"Stale"}')$$,
  '40001', 'CONFLICT', 'a save based on an old version is refused');

insert into public.content_drafts (entity_type, entity_id, data, base_version, updated_by)
  values ('pages', 'b4000000-0000-4000-8000-000000000001', '{"title":"Working"}', 2, (select ce from u));
select lives_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000001', 2,
  '{"title":"Alpha three","cover_media_id":"a4000000-0000-4000-8000-000000000001","body":{"type":"doc","content":[]}}')$$,
  'saving applies the working copy');
select is((select count(*)::int from public.content_drafts where entity_id = 'b4000000-0000-4000-8000-000000000001'), 0,
  'a save removes the working copy');
select is(array(select field from public.media_usages where entity_id = 'b4000000-0000-4000-8000-000000000001' order by 1),
  array['cover'], 'usages are rebuilt on every save (body image removed, cover added)');

select throws_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000001', 3,
  '{"title":"With undescribed photo","body":{"type":"doc","content":[{"type":"image","attrs":{"mediaId":"a4000000-0000-4000-8000-000000000002"}}]}}')$$,
  '23514', 'ALT_TEXT_REQUIRED', 'an image without a description cannot be placed');
select is((select title from public.pages where id = 'b4000000-0000-4000-8000-000000000001'), 'Alpha three',
  'a refused save changes nothing (one transaction)');
select throws_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000001', 3,
  '{"cover_media_id":"a4000000-0000-4000-8000-000000000003"}')$$,
  '23514', 'MEDIA_NOT_READY', 'an upload that has not been checked cannot be placed');
select throws_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000001', 3, '{"status":"published"}')$$,
  '22023', 'VALIDATION', 'the patch may only contain editable fields');
select throws_ok($$select public.save_content('news_articles', 'b4000000-0000-4000-8000-000000000001', 3, '{}')$$,
  '22023', 'VALIDATION', 'only registered content tables can be saved');

-- ── Transitions ────────────────────────────────────────────────────────────────────────────────────
select lives_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000001', 3, null, 'publish')$$,
  'publish without changes');
select is((select status::text from public.pages where id = 'b4000000-0000-4000-8000-000000000001'), 'published', 'the page is live');
select lives_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000001', 4, null, 'unpublish')$$,
  'hide from website');
select is((select status::text || coalesce(publish_at::text, '-') from public.pages where id = 'b4000000-0000-4000-8000-000000000001'),
  'draft-', 'hiding returns the page to draft and clears the date');
select lives_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000001', 5, null, 'publish', now() + interval '2 days')$$,
  'schedule for later');
select is((select status::text from public.pages where id = 'b4000000-0000-4000-8000-000000000001'), 'scheduled', 'a future date schedules the page');
select throws_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000001', 6, null, 'submit')$$,
  '42501', 'TRANSITION_DENIED', 'submit for review is unavailable while approval is off');
select throws_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000001', 6, null, 'fly')$$,
  '22023', 'VALIDATION', 'unknown operations are refused');
select tests.as_system();

select tests.set_feature('contentApproval', true);
insert into public.pages (id, title, slug, status) values ('b4000000-0000-4000-8000-000000000002', 'Beta', 'beta', 'draft');
select tests.authenticate_as((select ce from u));
select throws_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000002', 1, null, 'publish')$$,
  '42501', 'TRANSITION_DENIED', 'with approval on, an editor cannot publish');
select lives_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000002', 1, null, 'submit')$$,
  'with approval on, an editor submits for review');
select tests.as_system();
select tests.authenticate_as((select ht from u));
select lives_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000002', 2, null, 'publish')$$,
  'the headteacher approves');
select tests.as_system();
select tests.set_feature('contentApproval', false);

-- ── Page tree rules: children, system pages, restore, redirects ──────────────────────────────────
insert into public.pages (id, title, slug, status, publish_at) values
  ('b4000000-0000-4000-8000-000000000010', 'Parent', 'parent', 'published', now() - interval '1 day'),
  ('b4000000-0000-4000-8000-000000000020', 'Other root', 'other-root', 'published', now() - interval '1 day');
insert into public.pages (id, parent_id, title, slug, status, publish_at) values
  ('b4000000-0000-4000-8000-000000000011', 'b4000000-0000-4000-8000-000000000010', 'Child', 'child', 'published', now() - interval '1 day');
insert into public.pages (id, parent_id, title, slug, status) values
  ('b4000000-0000-4000-8000-000000000012', 'b4000000-0000-4000-8000-000000000011', 'Grandchild', 'grandchild', 'draft');
insert into public.pages (id, title, slug, status, system_key) values ('b4000000-0000-4000-8000-000000000030', 'Privacy notice', 'privacy-notice', 'draft', 'privacy-test');

select tests.authenticate_as((select ce from u));
select throws_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000010', 1, null, 'trash')$$,
  'P0001', 'PAGE_HAS_CHILDREN', 'a page with sub-pages cannot go to Trash');
select throws_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000030', 1, null, 'trash')$$,
  'P0001', 'SYSTEM_PAGE', 'system pages cannot go to Trash');
select throws_ok($$select public.move_page('b4000000-0000-4000-8000-000000000030', 1, 0, 'b4000000-0000-4000-8000-000000000020')$$,
  'P0001', 'SYSTEM_PAGE', 'system pages cannot be moved');
select throws_ok($$select public.move_page('b4000000-0000-4000-8000-000000000010', 1, 0, 'b4000000-0000-4000-8000-000000000011')$$,
  '22023', 'VALIDATION', 'a page cannot move under its own sub-page');
select throws_ok($$select public.move_page('b4000000-0000-4000-8000-000000000010', 1, 0, 'b4000000-0000-4000-8000-000000000020')$$,
  '22023', 'VALIDATION', 'moves cannot nest pages more than three levels deep');
select throws_ok($$select public.move_page('b4000000-0000-4000-8000-000000000011', 7, 0)$$,
  '40001', 'CONFLICT', 'a move based on an old version is refused');
select lives_ok($$select public.move_page('b4000000-0000-4000-8000-000000000011', 1, 0, 'b4000000-0000-4000-8000-000000000020')$$,
  'a published sub-page moves to another parent');
select tests.as_system();
select is((select path from public.pages where id = 'b4000000-0000-4000-8000-000000000012'), '/other-root/child/grandchild',
  'the moved page''s own sub-pages follow it');
select is((select to_path from public.redirects where from_path = '/parent/child'), '/other-root/child',
  'moving a published page leaves a redirect from its old address');

-- Restore into an address that is now taken: the slug gets a suffix and no redirect hijacks the live page.
insert into public.pages (id, title, slug, status, publish_at, deleted_at) values
  ('b4000000-0000-4000-8000-000000000040', 'Old fees', 'fees-info', 'published', now() - interval '9 days', now() - interval '1 day');
insert into public.pages (id, title, slug, status, publish_at) values
  ('b4000000-0000-4000-8000-000000000041', 'New fees', 'fees-info', 'published', now() - interval '1 hour');
select tests.authenticate_as((select ce from u));
select lives_ok($$select public.save_content('pages', 'b4000000-0000-4000-8000-000000000040', 1, null, 'restore')$$,
  'restore from Trash');
select tests.as_system();
select is((select path from public.pages where id = 'b4000000-0000-4000-8000-000000000040'), '/fees-info-2',
  'a restored page whose address is taken gets a numbered address');
select is((select count(*)::int from public.redirects where from_path = '/fees-info'), 0,
  'restoring never redirects away from a live page');

-- A new page at an address that used to redirect takes the address back once it is live.
insert into public.redirects (from_path, to_path, source) values ('/sports', '/athletics', 'slug_change');
insert into public.pages (title, slug, status) values ('Sports', 'sports', 'draft');
select is((select count(*)::int from public.redirects where from_path = '/sports'), 1,
  'a draft at a redirected address leaves the redirect working');
update public.pages set status = 'published', publish_at = now() where slug = 'sports';
select is((select count(*)::int from public.redirects where from_path = '/sports'), 0,
  'publishing a page at a redirected address removes the redirect');

-- ── Working copies are private to editors ─────────────────────────────────────────────────────────
insert into public.content_drafts (entity_type, entity_id, data, base_version, updated_by)
  values ('pages', 'b4000000-0000-4000-8000-000000000020', '{"title":"Unpublished thoughts"}', 1, (select ce from u));
select tests.as_anon();
select is(tests.visible_rows('public.content_drafts'), 0, 'visitors never see working copies');
select tests.as_system();
select tests.authenticate_as((select ro from u));
select is(tests.visible_rows('public.content_drafts'), 0, 'read-only staff do not see working copies');
select tests.as_system();

-- ── Scheduled publishing (cron) ───────────────────────────────────────────────────────────────────
insert into public.pages (id, title, slug, status, publish_at) values
  ('b4000000-0000-4000-8000-000000000050', 'Due', 'due-page', 'scheduled', now() - interval '1 minute'),
  ('b4000000-0000-4000-8000-000000000051', 'Later', 'later-page', 'scheduled', now() + interval '1 day');
select tests.authenticate_as((select sa from u), 'aal2');
select throws_ok($$select public.publish_due()$$, '42501', null, 'staff cannot run the publishing job');
select tests.as_system();
select tests.as_anon();
select throws_ok($$select public.publish_due()$$, '42501', null, 'visitors cannot run the publishing job');
select tests.as_system();
set local role service_role;
select is((select jsonb_path_query_array(public.publish_due(), '$[*].path')), '["/due-page"]'::jsonb,
  'the job publishes what is due and returns its address');
reset role;
select is((select status::text from public.pages where id = 'b4000000-0000-4000-8000-000000000051'), 'scheduled', 'future items stay scheduled');
select is((select count(*)::int from public.activity_logs where source = 'cron' and action = 'pages.publish'
  and entity_id = 'b4000000-0000-4000-8000-000000000050'), 1, 'scheduled publishing is audited as the system');

-- ── Media: only the server's checks can mark an upload usable ─────────────────────────────────────
select tests.authenticate_as((select em from u));
insert into public.media_assets (id, kind, bucket, path, mime_type, size_bytes, width, height, confirmed_at, uploaded_by)
  values ('a4000000-0000-4000-8000-000000000009', 'image', 'media',
          'a4000000-0000-4000-8000-000000000009/a4000000-0000-4000-8000-0000000000f9.jpg', 'image/jpeg', 5, 9999, 9999, now(),
          (select em from u));
select is((select (confirmed_at is null and width is null)::text from public.media_assets where id = 'a4000000-0000-4000-8000-000000000009'),
  'true', 'a new upload always starts unchecked, whatever the client sends');
select throws_ok($$update public.media_assets set width = 10 where id = 'a4000000-0000-4000-8000-000000000001'$$,
  '42501', 'FORBIDDEN', 'file facts cannot be edited directly');
select lives_ok($$update public.media_assets set alt_text = 'A described photo, edited' where id = 'a4000000-0000-4000-8000-000000000001'$$,
  'descriptions can be edited');
select throws_ok($$select public.confirm_media_asset((select payload from tk), '{"issuedAt":"1","ipHash":"","mac":"00"}')$$,
  '42501', 'TICKET_INVALID', 'confirmation needs a server ticket');
select tests.as_system();
select tests.authenticate_as((select ce from u));
select throws_ok($$select public.confirm_media_asset((select payload from tk), (select ticket from tk))$$,
  '42501', 'FORBIDDEN', 'only the uploader confirms a new upload');
select tests.as_system();
update public.media_assets set uploaded_by = (select em from u) where id = 'a4000000-0000-4000-8000-000000000003';
select tests.authenticate_as((select em from u));
select lives_ok($$select public.confirm_media_asset((select payload from tk), (select ticket from tk))$$,
  'the uploader confirms with a server ticket');
select is((select (confirmed_at is not null and width = 640)::text from public.media_assets where id = 'a4000000-0000-4000-8000-000000000003'),
  'true', 'confirmation records the checked file facts');
select throws_ok($$select public.confirm_media_asset((select payload from tk), (select ticket from tk))$$,
  '42501', 'TICKET_INVALID', 'a ticket works once');
select tests.as_system();
select tests.as_anon();
select is(tests.visible_rows('public.media_assets', $$id = 'a4000000-0000-4000-8000-000000000009'$$), 0,
  'visitors never see unchecked uploads');
select tests.as_system();

-- Media used on a page cannot be trashed; purging the page frees it.
select tests.authenticate_as((select ce from u));
select throws_ok($$update public.media_assets set deleted_at = now() where id = 'a4000000-0000-4000-8000-000000000001'$$,
  '23503', 'MEDIA_IN_USE', 'media used on a page cannot go to Trash');
select tests.as_system();
update public.pages set deleted_at = now() where id = 'b4000000-0000-4000-8000-000000000001';
delete from public.pages where id = 'b4000000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.media_usages where entity_id = 'b4000000-0000-4000-8000-000000000001'), 0,
  'permanently deleting a page removes its usages');

-- ── Staff names for "last edited by" ──────────────────────────────────────────────────────────────
select tests.authenticate_as((select ce from u));
select is((select full_name from public.profile_names(array[(select ht from u)])), 'ht4', 'staff see colleagues'' names');
select tests.as_system();

select * from finish();
rollback;
