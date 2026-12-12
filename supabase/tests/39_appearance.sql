-- Appearance publishing (Phase 5, ADR-019): changes wait in the editor's own working copy and go
-- live together through publish_appearance (one transaction, one version check, per-section rights);
-- images used by settings are tracked; the About and Legal system pages exist as drafts.
begin;
select plan(22);
create temp table u on commit drop as select
  tests.create_user('adm39@example.test', 'school_admin') as adm,
  tests.create_user('ce39@example.test', 'content_editor') as ce,
  tests.create_user('ro39@example.test', 'read_only_staff') as ro;
grant select on u to authenticated;

insert into public.media_assets (id, kind, bucket, path, mime_type, size_bytes, width, height, alt_text) values
  ('39000000-0000-4000-8000-0000000000a1', 'image', 'media',
   '39000000-0000-4000-8000-0000000000a1/39000000-0000-4000-8000-0000000000b1.png', 'image/png', 1000, 400, 200,
   'School crest'),
  ('39000000-0000-4000-8000-0000000000a2', 'image', 'media',
   '39000000-0000-4000-8000-0000000000a2/39000000-0000-4000-8000-0000000000b2.jpg', 'image/jpeg', 1000, 800, 600,
   'Pupils on sports day'),
  ('39000000-0000-4000-8000-0000000000a3', 'image', 'media',
   '39000000-0000-4000-8000-0000000000a3/39000000-0000-4000-8000-0000000000b3.jpg', 'image/jpeg', 1000, 800, 600, null);

-- ── Working copies ────────────────────────────────────────────────────────────────────────────────
select tests.authenticate_as((select adm from u));
select lives_ok($$select public.save_working_copy('appearance', '00000000-0000-4000-8000-000000000001', 1,
  '{"theme":{"primary":"#1f3a5f"}}')$$, 'an administrator keeps an appearance working copy');
select tests.as_system();

select tests.authenticate_as((select ce from u));
select throws_ok($$select public.save_working_copy('appearance', '00000000-0000-4000-8000-000000000001', 1, '{}')$$,
  '42501', null, 'no appearance working copy without appearance.manage');
select is(tests.visible_rows('public.content_drafts', $$entity_type = 'appearance'$$), 0,
  'nobody else sees the administrator''s unpublished appearance');
select tests.as_system();

-- ── Publishing ────────────────────────────────────────────────────────────────────────────────────
create temp table v on commit drop as select version as before from public.site_settings where id = 1;
grant select on v to authenticated;

select tests.authenticate_as((select ce from u));
select throws_ok($$select public.publish_appearance('{"theme":{"template":"modern-academic"}}', (select before from v))$$,
  '42501', null, 'publishing appearance needs appearance.manage');
select tests.as_system();

select tests.authenticate_as((select adm from u));
select throws_ok($$select public.publish_appearance('{"contact":{}}', (select before from v))$$,
  '22023', null, 'only appearance sections can be published from the Appearance screen');
select throws_ok($$select public.publish_appearance('{}', (select before from v))$$,
  '22023', null, 'publishing nothing is refused');
select throws_ok($$select public.publish_appearance('{"theme":{"template":"modern-academic"}}', (select before from v) - 1)$$,
  '40001', null, 'a stale version gets the conflict error');
select is(public.publish_appearance(jsonb_build_object(
    'identity', jsonb_build_object('logoMediaId', '39000000-0000-4000-8000-0000000000a1'),
    'theme', (select data -> 'theme' from public.site_settings where id = 1) || '{"template":"modern-academic"}',
    'homepage', '[{"id":"h","type":"hero","visible":true,"settings":{"slides":[{"mediaId":"39000000-0000-4000-8000-0000000000a2","heading":"Sports day"}]}}]'::jsonb),
  (select before from v)), (select before + 1 from v), 'several sections publish together with one version bump');
select tests.as_system();

select is((select data #>> '{theme,template}' from public.site_settings where id = 1), 'modern-academic',
  'the theme is live');
select is((select data #>> '{identity,logoMediaId}' from public.site_settings where id = 1),
  '39000000-0000-4000-8000-0000000000a1', 'the logo is live');
select isnt((select data #>> '{identity,name}' from public.site_settings where id = 1), null,
  'publishing the logo keeps the school name (identity is merged, not replaced)');
select is((select count(*)::int from public.activity_logs where action = 'settings.published'
             and metadata -> 'sections' ?& array['identity', 'theme', 'homepage']), 1,
  'one audit entry lists the sections published');

-- ── Images used by settings ──────────────────────────────────────────────────────────────────────
select is((select count(*)::int from public.media_usages where entity_type = 'site_settings'
             and media_id in ('39000000-0000-4000-8000-0000000000a1', '39000000-0000-4000-8000-0000000000a2')), 2,
  'the logo and the hero photo are recorded as in use');
select throws_ok($$update public.media_assets set deleted_at = now() where id = '39000000-0000-4000-8000-0000000000a2'$$,
  '23503', 'MEDIA_IN_USE', 'a photo on the homepage cannot be trashed');

select tests.authenticate_as((select adm from u));
select throws_ok($$select public.publish_appearance(
    '{"seo":{"defaultTitleTemplate":"%s","defaultDescription":"","ogImageMediaId":"39000000-0000-4000-8000-0000000000a3","indexable":false}}',
    (select before + 1 from v))$$,
  '23514', 'ALT_TEXT_REQUIRED', 'an undescribed photo cannot be used by the settings');
select is(public.publish_appearance('{"homepage":[]}', (select before + 1 from v)), (select before + 2 from v),
  'removing the hero ...');
select tests.as_system();
select is((select count(*)::int from public.media_usages where entity_type = 'site_settings'
             and media_id = '39000000-0000-4000-8000-0000000000a2'), 0, '... releases its photo');

-- ── Read-only staff ──────────────────────────────────────────────────────────────────────────────
select tests.authenticate_as((select ro from u));
select throws_ok($$select public.publish_appearance('{"homepage":[]}', (select before + 2 from v))$$,
  '42501', null, 'read-only staff cannot publish');
select tests.as_system();

-- ── System pages (P5-F) ──────────────────────────────────────────────────────────────────────────
select is((select count(*)::int from public.pages where system_key in
    ('about', 'about_overview', 'about_history', 'about_vision', 'about_values', 'about_leadership',
     'legal', 'legal_privacy', 'legal_terms') and deleted_at is null), 9,
  'the About and Legal pages exist');
select is((select path from public.pages where system_key = 'legal_privacy'), '/legal/privacy',
  'the privacy policy lives at /legal/privacy');
select private.ensure_system_pages();
select is((select count(*)::int from public.pages where system_key like 'about%' or system_key like 'legal%'), 9,
  'creating them again changes nothing');
select is((select data #>> '{legal,privacyPageId}' from public.site_settings where id = 1),
  (select id::text from public.pages where system_key = 'legal_privacy'), 'the settings point at the privacy page');

select * from finish();
rollback;
