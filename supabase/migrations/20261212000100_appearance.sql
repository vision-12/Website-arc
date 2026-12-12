-- Appearance publishing and institutional pages (Phase 5, docs/plan/phase-05.md, ADR-019): appearance
-- working copies, publish_appearance(), "used in" tracking for images in the settings, and the About
-- and Legal system pages (P5-F).

-- ── Working copies for the Appearance screen (P5-A) ───────────────────────────────────────────────
alter table public.content_drafts drop constraint content_drafts_entity_type_check;
alter table public.content_drafts add constraint content_drafts_entity_type_check check (entity_type in
  ('pages', 'news', 'academics', 'events', 'gallery', 'staff', 'resources', 'appearance'));

-- The permission that lets someone keep a working copy of this kind of item.
create or replace function private.draft_permission(p_entity_type text)
returns text language sql immutable set search_path = '' as $$
  select case p_entity_type when 'appearance' then 'appearance.manage' else p_entity_type || '.edit' end
$$;
grant execute on function private.draft_permission(text) to authenticated;

drop policy content_drafts_select on public.content_drafts;
drop policy content_drafts_insert on public.content_drafts;
drop policy content_drafts_update on public.content_drafts;
drop policy content_drafts_delete on public.content_drafts;
create policy content_drafts_select on public.content_drafts for select to authenticated
  using (updated_by = (select auth.uid()) and public.has_permission(private.draft_permission(entity_type)));
create policy content_drafts_insert on public.content_drafts for insert to authenticated
  with check (updated_by = (select auth.uid()) and public.has_permission(private.draft_permission(entity_type)));
create policy content_drafts_update on public.content_drafts for update to authenticated
  using (updated_by = (select auth.uid()) and public.has_permission(private.draft_permission(entity_type)))
  with check (updated_by = (select auth.uid()) and public.has_permission(private.draft_permission(entity_type)));
create policy content_drafts_delete on public.content_drafts for delete to authenticated
  using (updated_by = (select auth.uid()) and public.has_permission(private.draft_permission(entity_type)));

create or replace function public.content_editors(p_entity_type text, p_entity_id uuid)
returns table (user_id uuid, full_name text, updated_at timestamptz, base_version integer)
language sql stable security definer set search_path = '' as $$
  select d.updated_by, p.full_name, d.updated_at, d.base_version
    from public.content_drafts d
    join public.profiles p on p.id = d.updated_by
   where public.has_permission(private.draft_permission(p_entity_type))
     and d.entity_type = p_entity_type and d.entity_id = p_entity_id
     and d.updated_by <> (select auth.uid())
   order by d.updated_at desc
$$;

-- ── Images used by the settings ("used in", P4-E) ─────────────────────────────────────────────────
-- The settings row is one item: entity_type 'site_settings', this fixed id.
create or replace function private.settings_entity_id()
returns uuid language sql immutable set search_path = '' as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;

-- Every media id in a settings section: any key named mediaId or ending in MediaId, at any depth
-- (logo, favicon, sharing image, hero slides, photos, images inside rich text).
create or replace function private.settings_media_ids(p_value jsonb)
returns uuid[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct (kv ->> 'value')::uuid), '{}'::uuid[])
    from jsonb_path_query(coalesce(p_value, '{}'::jsonb), 'strict $.** ? (@.type() == "object").keyvalue()') kv
   where kv ->> 'key' ~ '(^m|M)ediaId$'
     and (kv ->> 'value') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$$;

create or replace function private.settings_media_usages()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_section text;
begin
  foreach v_section in array array['identity', 'seo', 'homepage'] loop
    if tg_op = 'INSERT' or (new.data -> v_section) is distinct from (old.data -> v_section) then
      perform private.sync_media_usages('site_settings', private.settings_entity_id(), v_section,
                                        private.settings_media_ids(new.data -> v_section));
    end if;
  end loop;
  return null;
end $$;
create trigger site_settings_media_usages after insert or update of data on public.site_settings
  for each row execute function private.settings_media_usages();

-- ── Publishing appearance changes together (P5-A) ─────────────────────────────────────────────────
-- Applies several appearance sections in one statement with one version check. identity is merged
-- (the Appearance screen changes only the logo and favicon); the other sections are replaced. The
-- caller's appearance working copy is removed in the same transaction.
create or replace function public.publish_appearance(p_sections jsonb, p_version integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_allowed constant text[] := array['identity', 'theme', 'navigation', 'homepage', 'footer', 'social', 'seo'];
  v_keys text[];
  v_key text;
  v_data jsonb;
  v_version integer;
begin
  if not public.has_permission('appearance.manage') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if jsonb_typeof(p_sections) is distinct from 'object' then
    raise exception 'VALIDATION' using errcode = '22023', detail = 'Nothing to publish.';
  end if;
  select coalesce(array_agg(k order by k), '{}') into v_keys from jsonb_object_keys(p_sections) k;
  if cardinality(v_keys) = 0 then raise exception 'VALIDATION' using errcode = '22023', detail = 'Nothing to publish.'; end if;
  if not v_keys <@ v_allowed then
    raise exception 'VALIDATION' using errcode = '22023', detail = 'Only appearance settings can be published here.';
  end if;

  select data into v_data from public.site_settings where id = 1 and version = p_version for update;
  if v_data is null then raise exception 'CONFLICT' using errcode = '40001'; end if;
  foreach v_key in array v_keys loop
    v_data := jsonb_set(v_data, array[v_key],
      case when v_key = 'identity' then coalesce(v_data -> 'identity', '{}') || (p_sections -> 'identity')
           else p_sections -> v_key end, true);
  end loop;

  update public.site_settings
     set data = v_data, version = version + 1, updated_by = (select auth.uid()), updated_at = now()
   where id = 1
  returning version into v_version;

  delete from public.content_drafts
   where entity_type = 'appearance' and updated_by = (select auth.uid());

  insert into public.activity_logs (source, actor_id, actor_label, action, entity_type, entity_id, summary, metadata)
  values ('app', (select auth.uid()), (select full_name from public.profiles where id = (select auth.uid())),
          'settings.published', 'site_settings', 'site_settings', 'Published website appearance changes',
          jsonb_build_object('sections', to_jsonb(v_keys), 'version', v_version));
  return v_version;
end $$;
revoke all on function public.publish_appearance(jsonb, integer) from public, anon;
grant execute on function public.publish_appearance(jsonb, integer) to authenticated, service_role;

-- ── About and Legal system pages (P5-F) ───────────────────────────────────────────────────────────
-- A Tiptap document from text blocks: "## " starts a heading, everything else is a paragraph.
create or replace function private.simple_doc(p_blocks text[])
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('type', 'doc', 'content', coalesce(jsonb_agg(
    case when b like '## %'
      then jsonb_build_object('type', 'heading', 'attrs', jsonb_build_object('level', 2),
             'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', substr(b, 4))))
      else jsonb_build_object('type', 'paragraph',
             'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', b)))
    end order by o), '[]'::jsonb))
    from unnest(p_blocks) with ordinality as t (b, o)
$$;

-- Creates the built-in About and Legal pages as drafts, once. A page already at the same place (for
-- example the demo school's History page) becomes the built-in page instead of being duplicated.
-- Never publishes anything; points site_settings.legal at the privacy and terms pages if unset.
create or replace function private.ensure_system_pages()
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_parent uuid;
  v_existing uuid;
begin
  for r in select * from (values
    (1, 'about', null, 'about', 'About the school', 'How the school started, what it stands for and who leads it.',
      array['Write a short introduction to the school here: where it is, who it serves and what makes it different.']),
    (2, 'about_overview', 'about', 'overview', 'School overview', 'The school at a glance.',
      array['Describe the school in a few paragraphs: its type, age range, curriculum, size and setting.']),
    (3, 'about_history', 'about', 'history', 'History', 'How the school began and grew.',
      array['Tell the story of the school: when and why it was founded, and the milestones since.']),
    (4, 'about_vision', 'about', 'vision-and-mission', 'Vision and mission', 'What the school is working towards.',
      array['## Vision', 'Write the school''s vision in one or two sentences.',
            '## Mission', 'Write the school''s mission: how it pursues the vision day to day.']),
    (5, 'about_values', 'about', 'core-values', 'Core values', 'The values the school lives by.',
      array['List the school''s core values, with a sentence on what each means in practice.']),
    (6, 'about_leadership', 'about', 'leadership', 'Leadership', 'The head teacher, deputies and governors.',
      array['Introduce the head teacher, the deputies and the board of governors.']),
    (7, 'legal', null, 'legal', 'Legal', 'Privacy policy and terms of use.',
      array['The school''s privacy policy and terms of use for this website.']),
    (8, 'legal_privacy', 'legal', 'privacy', 'Privacy policy', 'How the school uses personal information.',
      array['[To be completed and approved by the school''s lawyer before this page is published.]',
            '## Who we are',
            'This website is run by [school name], the data controller under the Data Protection and Privacy Act, 2019. Contact: [name, email address and phone number of the person responsible for data protection].',
            '## What we collect and why',
            '[List what the website collects, for example enquiry messages and admission applications, and why each is needed.]',
            '## Who processes data for us, and where it is stored',
            'Supabase Inc. stores the website''s database and files and handles staff sign-in. Data is stored in [region, for example Ireland, European Union].',
            'Vercel Inc. hosts the website. Pages are served from [region].',
            'Resend Inc. sends the website''s emails, such as application acknowledgements, from [region].',
            'These services are outside Uganda. [Describe the safeguards in place, as section 19 of the Act requires.]',
            '## How long we keep it',
            '[State how long each kind of information is kept.]',
            '## Your rights',
            '[Explain how to ask for a copy of your information, correct it or have it deleted, and how to complain to the Personal Data Protection Office.]']),
    (9, 'legal_terms', 'legal', 'terms', 'Terms of use', 'The rules for using this website.',
      array['[To be completed and approved by the school''s lawyer before this page is published.]',
            '## Using this website',
            '[Describe acceptable use of the website.]',
            '## Content and copyright',
            '[State who owns the text, photos and documents on the website.]',
            '## Contact',
            '[How to contact the school about this website.]'])
  ) as s (ord, key, parent_key, slug, title, excerpt, blocks) order by ord loop
    continue when exists (select 1 from public.pages p where p.system_key = r.key);
    v_parent := case when r.parent_key is null then null
                     else (select p.id from public.pages p where p.system_key = r.parent_key) end;
    select p.id into v_existing from public.pages p
     where p.parent_id is not distinct from v_parent and p.slug = r.slug
       and p.system_key is null and p.deleted_at is null
     limit 1;
    if v_existing is not null then
      update public.pages set system_key = r.key where id = v_existing;
    else
      insert into public.pages (parent_id, title, slug, body, excerpt, system_key, show_in_nav, nav_order)
      values (v_parent, r.title, r.slug, private.simple_doc(r.blocks), r.excerpt, r.key,
              r.key not like 'legal%', r.ord * 10);
    end if;
  end loop;

  update public.site_settings s
     set data = jsonb_set(jsonb_set(s.data, '{legal,privacyPageId}',
                  coalesce(nullif(s.data #> '{legal,privacyPageId}', 'null'::jsonb), to_jsonb((select p.id::text from public.pages p where p.system_key = 'legal_privacy')))),
                  '{legal,termsPageId}',
                  coalesce(nullif(s.data #> '{legal,termsPageId}', 'null'::jsonb),
                           to_jsonb((select p.id::text from public.pages p where p.system_key = 'legal_terms'))))
   where s.id = 1
     and (s.data #>> '{legal,privacyPageId}' is null or s.data #>> '{legal,termsPageId}' is null);
end $$;
revoke all on function private.ensure_system_pages() from public, anon, authenticated;

-- An installed school gets its pages now; a fresh database gets them after its seed (see seeds).
do $$ begin
  if exists (select 1 from public.site_settings where id = 1) then perform private.ensure_system_pages(); end if;
end $$;
