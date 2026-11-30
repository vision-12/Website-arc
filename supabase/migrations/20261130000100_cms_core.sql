-- Phase 4: CMS core (plan docs/plan/phase-04.md §3; spec D3, D4, D12, §2.3, §4.1, §4.2, §4.8).
-- Everything here keeps RLS and the lifecycle trigger as the authority: the RPCs that change content
-- are security invoker; the few definer helpers re-check permissions themselves.

-- ── Content registry ──────────────────────────────────────────────────────────────────────────────
-- One row per publishable table. save_content() and publish_due() work on registered tables only, so
-- later modules (news, events, …) register themselves instead of adding new RPCs.
create table private.content_entities (
  table_name text primary key,                -- public.<table_name>; also media_usages.entity_type
  module text not null,                       -- permission module and content_drafts.entity_type
  editable text[] not null,                   -- columns save_content() may write from a patch
  media jsonb not null default '[]',          -- [{field, column, path?}]: where media ids live
  slug_column text                            -- numbered on restore when the address is taken
);
alter table private.content_entities enable row level security;
revoke all on private.content_entities from public, anon, authenticated;

create or replace function private.content_entity(p_table text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(e) from private.content_entities e where e.table_name = p_table
$$;
revoke all on function private.content_entity(text) from public, anon, authenticated;
grant execute on function private.content_entity(text) to authenticated, service_role;

-- Purging a row also removes its media usages and working copy (neither has a foreign key).
create or replace function private.content_entity_cleanup()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.media_usages where entity_type = tg_table_name and entity_id = old.id;
  delete from public.content_drafts where entity_type = tg_argv[0] and entity_id = old.id;
  return null;
end $$;

create or replace function private.register_content_entity(
  p_table text, p_module text, p_editable text[], p_media jsonb, p_slug_column text default 'slug')
returns void language plpgsql set search_path = '' as $$
begin
  insert into private.content_entities (table_name, module, editable, media, slug_column)
  values (p_table, p_module, p_editable, p_media, p_slug_column)
  on conflict (table_name) do update
    set module = excluded.module, editable = excluded.editable, media = excluded.media, slug_column = excluded.slug_column;
  execute format('drop trigger if exists %I on public.%I', p_table || '_90_cleanup', p_table);
  execute format('create trigger %I after delete on public.%I for each row execute function private.content_entity_cleanup(%L)',
    p_table || '_90_cleanup', p_table, p_module);
end $$;
revoke all on function private.register_content_entity(text, text, text[], jsonb, text) from public, anon, authenticated;

select private.register_content_entity('pages', 'pages',
  array['title', 'slug', 'body', 'body_text', 'excerpt', 'layout', 'show_in_nav', 'seo', 'cover_media_id'],
  '[{"field": "cover", "column": "cover_media_id"},
    {"field": "body", "column": "body", "path": "lax $.** ? (@.type == \"image\").attrs.mediaId"},
    {"field": "seo", "column": "seo", "path": "lax $.ogImageMediaId"}]');

-- ── Lifecycle trigger, revised ────────────────────────────────────────────────────────────────────
-- Changes against Phase 2: (1) ordering columns (nav_order, sort_order) are not content, so reordering
-- never needs approval; (2) redirects are written only for live → live moves, never when a row
-- leaves or returns from Trash (a restored row may take a numbered address while another row owns
-- the old one); (3) a row that goes live at an address takes it back from any redirect.
create or replace function private.content_lifecycle_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_module text := tg_argv[0];
  v_end boolean := private.is_end_user();
  v_approval boolean := private.feature_enabled('contentApproval');
  v_edit text := v_module || '.edit';
  v_publish text;
  v_delete text := v_module || '.delete';
  v_ignore text[] := array['version', 'updated_at', 'updated_by', 'deleted_at', 'deleted_by', 'status',
                           'publish_at', 'published_at', 'path', 'search', 'nav_order', 'sort_order'];
  v_content_changed boolean;
  v_path text;
begin
  if v_module = 'admissions' then
    v_edit := 'admissions.manage'; v_delete := 'admissions.manage'; v_publish := 'admissions.manage';
  else
    v_publish := v_module || case when v_approval then '.approve' else '.publish' end;
  end if;

  if tg_op = 'INSERT' then
    new.version := 1;
    new.created_by := coalesce(new.created_by, (select auth.uid()));
    new.updated_by := (select auth.uid());
    if v_end then
      if new.status = 'in_review' and not v_approval then
        raise exception 'TRANSITION_DENIED' using errcode = '42501', detail = 'approval workflow is off';
      elsif new.status not in ('draft', 'in_review') then
        perform private.require(v_publish);
      end if;
      new.deleted_at := null;
    end if;
  else
    new.version := old.version + 1;
    new.updated_at := now();
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_by := coalesce((select auth.uid()), new.updated_by);

    if v_end then
      if new.deleted_at is distinct from old.deleted_at then
        perform private.require(v_delete);
        new.deleted_by := case when new.deleted_at is null then null else (select auth.uid()) end;
      end if;

      if new.status is distinct from old.status then
        if new.status = 'in_review' then
          if not v_approval then
            raise exception 'TRANSITION_DENIED' using errcode = '42501', detail = 'approval workflow is off';
          end if;
          perform private.require(v_edit);
        elsif old.status = 'in_review' and new.status = 'draft' then
          perform private.require(case when v_module = 'admissions' then v_publish else v_module || '.approve' end);
        else
          perform private.require(v_publish);
        end if;
      end if;

      v_content_changed := (to_jsonb(new) - v_ignore) is distinct from (to_jsonb(old) - v_ignore);
      if v_content_changed then
        -- Changing what the public currently sees is a publish action (spec §2.3).
        perform private.require(case when old.status in ('published', 'scheduled') then v_publish else v_edit end);
      end if;
    end if;

    -- A slug change or move of something that has been public leaves a permanent redirect (MP §4.2).
    if old.published_at is not null and old.deleted_at is null and new.deleted_at is null then
      perform private.write_redirect(private.public_path(tg_table_name, to_jsonb(old)),
                                     private.public_path(tg_table_name, to_jsonb(new)));
    end if;
  end if;

  if new.status in ('published', 'scheduled') and new.publish_at is null then
    new.publish_at := now();
  end if;
  if new.status = 'published' and new.published_at is null then
    new.published_at := now();
  end if;

  -- A live row owns its address: an older redirect from it would hide the row.
  if new.status = 'published' and new.deleted_at is null then
    v_path := private.public_path(tg_table_name, to_jsonb(new));
    if v_path is not null then
      delete from public.redirects where from_path = v_path;
    end if;
  end if;
  return new;
end $$;

-- ── Page tree rules ───────────────────────────────────────────────────────────────────────────────
create or replace function private.page_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ancestor uuid; v_steps int := 0;
begin
  if tg_op = 'INSERT' then
    if private.is_end_user() then new.system_key := null; end if;
  else
    if private.is_end_user() and new.system_key is distinct from old.system_key then
      raise exception 'FORBIDDEN' using errcode = '42501', detail = 'system_key is set at provisioning';
    end if;
    if old.system_key is not null and (new.parent_id is distinct from old.parent_id
        or (new.deleted_at is not null and old.deleted_at is null)) then
      raise exception 'SYSTEM_PAGE' using errcode = 'P0001';
    end if;
    if new.deleted_at is not null and old.deleted_at is null
       and exists (select 1 from public.pages c where c.parent_id = new.id and c.deleted_at is null) then
      raise exception 'PAGE_HAS_CHILDREN' using errcode = 'P0001';
    end if;
    -- No cycles: the new parent may not be this page or one of its descendants.
    if new.parent_id is distinct from old.parent_id and new.parent_id is not null then
      v_ancestor := new.parent_id;
      while v_ancestor is not null and v_steps < 10 loop
        if v_ancestor = new.id then
          raise exception 'VALIDATION' using errcode = '22023', detail = 'A page cannot be moved under its own sub-page.';
        end if;
        select parent_id into v_ancestor from public.pages where id = v_ancestor;
        v_steps := v_steps + 1;
      end loop;
    end if;
  end if;
  -- A live page cannot sit under a page in Trash.
  if new.deleted_at is null and new.parent_id is not null
     and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id or old.deleted_at is not null)
     and exists (select 1 from public.pages p where p.id = new.parent_id and p.deleted_at is not null) then
    raise exception 'PARENT_IN_TRASH' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger pages_05_rules before insert or update on public.pages
  for each row execute function private.page_rules();

-- Fix (Phase 2): the subtree cascade was declared "after update of path", which fires only when
-- path is in the UPDATE's SET list. path is computed by a BEFORE trigger, so sub-pages never
-- followed a renamed or moved parent. Fire on the actual change instead.
drop trigger pages_30_path_cascade on public.pages;
create trigger pages_30_path_cascade after update on public.pages
  for each row when (new.path is distinct from old.path) execute function private.page_path_cascade();

create index pages_scheduled_idx on public.pages (publish_at) where status = 'scheduled' and deleted_at is null;
create index pages_parent_order_idx on public.pages (parent_id, nav_order) where deleted_at is null;

-- ── Working copies (D4) ───────────────────────────────────────────────────────────────────────────
-- Approvers read working copies (to publish an editor's changes to a live item) and may clear a
-- review request; only editors write them.
alter table public.content_drafts
  add column submitted_at timestamptz,
  add column submitted_by uuid references public.profiles (id) on delete set null;
create index content_drafts_submitted_by_idx on public.content_drafts (submitted_by);
create index content_drafts_submitted_idx on public.content_drafts (submitted_at) where submitted_at is not null;

drop policy content_drafts_all on public.content_drafts;
create policy content_drafts_select on public.content_drafts for select to authenticated
  using (public.has_permission(entity_type || '.edit') or public.has_permission(entity_type || '.publish')
         or public.has_permission(entity_type || '.approve'));
create policy content_drafts_insert on public.content_drafts for insert to authenticated
  with check (public.has_permission(entity_type || '.edit') and updated_by = (select auth.uid()));
create policy content_drafts_update on public.content_drafts for update to authenticated
  using (public.has_permission(entity_type || '.edit') or public.has_permission(entity_type || '.approve'))
  with check ((public.has_permission(entity_type || '.edit') and updated_by = (select auth.uid()))
              or public.has_permission(entity_type || '.approve'));
create policy content_drafts_delete on public.content_drafts for delete to authenticated
  using (public.has_permission(entity_type || '.edit') or public.has_permission(entity_type || '.publish')
         or public.has_permission(entity_type || '.approve'));

-- Autosave (spec §4.1): one working copy per item, throttled to one write per 4 s per editor.
-- Returns whether it was written and who else wrote it in the last two minutes, if anyone.
create or replace function public.autosave_content(p_table text, p_id uuid, p_base_version integer, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_entity jsonb := private.content_entity(p_table);
  v_me uuid := (select auth.uid());
  v_prev public.content_drafts;
  v_written boolean := false;
begin
  if v_entity is null or jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'VALIDATION' using errcode = '22023';
  end if;
  select * into v_prev from public.content_drafts where entity_type = v_entity ->> 'module' and entity_id = p_id;
  if v_prev.entity_id is null or v_prev.updated_by is distinct from v_me or v_prev.updated_at < now() - interval '4 seconds' then
    insert into public.content_drafts (entity_type, entity_id, data, base_version, updated_by, updated_at)
    values (v_entity ->> 'module', p_id, p_data, p_base_version, v_me, now())
    on conflict (entity_type, entity_id) do update
      set data = excluded.data, base_version = excluded.base_version, updated_by = excluded.updated_by,
          updated_at = excluded.updated_at, submitted_at = null, submitted_by = null;
    v_written := true;
  end if;
  return jsonb_build_object('written', v_written,
    'otherEditor', case when v_prev.updated_by is distinct from v_me and v_prev.updated_at > now() - interval '2 minutes'
                        then v_prev.updated_by end);
end $$;
revoke all on function public.autosave_content(text, uuid, integer, jsonb) from public, anon;
grant execute on function public.autosave_content(text, uuid, integer, jsonb) to authenticated;

-- ── Media: only the server's checks make an upload usable (spec §4.2) ─────────────────────────────
alter table public.media_assets add column confirmed_at timestamptz default now();
grant select (confirmed_at) on public.media_assets to anon;

create or replace function private.media_assets_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_end_user() or current_setting('app.trusted_rpc', true) = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    new.confirmed_at := null; new.width := null; new.height := null; new.lqip := null; new.blurhash := null;
    new.replaced_at := null; new.deleted_at := null; new.deleted_by := null; new.version := 1;
    return new;
  end if;
  if (new.kind, new.bucket, new.path, new.mime_type, new.size_bytes, new.width, new.height, new.lqip, new.blurhash,
      new.confirmed_at, new.uploaded_by, new.replaced_at, new.created_at)
     is distinct from
     (old.kind, old.bucket, old.path, old.mime_type, old.size_bytes, old.width, old.height, old.lqip, old.blurhash,
      old.confirmed_at, old.uploaded_by, old.replaced_at, old.created_at) then
    raise exception 'FORBIDDEN' using errcode = '42501', detail = 'file facts change only through confirm_media_asset';
  end if;
  return new;
end $$;
create trigger media_assets_guard before insert or update on public.media_assets
  for each row execute function private.media_assets_guard();

drop policy media_assets_select on public.media_assets;
create policy media_assets_select on public.media_assets for select to anon, authenticated
  using ((deleted_at is null and confirmed_at is not null) or (select public.has_permission('media.view')));
drop policy media_assets_delete on public.media_assets;
create policy media_assets_delete on public.media_assets for delete to authenticated
  using ((deleted_at is not null and (select public.has_permission('trash.purge')))
         or (confirmed_at is null and uploaded_by = (select auth.uid())));

-- An image must be checked, not in Trash, and described before it is placed (MP §5.9).
create or replace function private.media_usage_requires_alt()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v public.media_assets;
begin
  select * into v from public.media_assets m where m.id = new.media_id;
  if v.id is null or v.confirmed_at is null or v.deleted_at is not null then
    raise exception 'MEDIA_NOT_READY' using errcode = '23514';
  end if;
  if v.kind = 'image' and coalesce(trim(v.alt_text), '') = '' then
    raise exception 'ALT_TEXT_REQUIRED' using errcode = '23514';
  end if;
  return new;
end $$;

-- Records the server's checks. The payload is signed by the server (spec D5 ticket, purpose
-- 'media.confirm'), so a staff member cannot mark an unchecked file as checked by calling this
-- directly. First confirmation: the uploader, same path. Replace in place: media.edit, a new path
-- under the same asset id, and the version the replacement was based on.
create or replace function public.confirm_media_asset(p_payload text, p_ticket jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
  v_asset public.media_assets;
  v_old_path text;
  v_replace boolean;
begin
  perform private.verify_ticket('media.confirm', p_payload, p_ticket);
  v := p_payload::jsonb;
  select * into v_asset from public.media_assets where id = (v ->> 'id')::uuid for update;
  if v_asset.id is null or v_asset.deleted_at is not null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  v_old_path := v_asset.path;
  v_replace := v_asset.confirmed_at is not null;
  if v_replace then
    if not public.has_permission('media.edit') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
    if (v ->> 'baseVersion')::int is distinct from v_asset.version then
      raise exception 'CONFLICT' using errcode = '40001';
    end if;
    if v ->> 'path' = v_asset.path or split_part(v ->> 'path', '/', 1) <> v_asset.id::text then
      raise exception 'VALIDATION' using errcode = '22023', detail = 'a replacement needs a new path under the asset';
    end if;
  else
    if not public.has_permission('media.create') or v_asset.uploaded_by is distinct from (select auth.uid()) then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if v ->> 'path' is distinct from v_asset.path then
      raise exception 'VALIDATION' using errcode = '22023', detail = 'path mismatch';
    end if;
  end if;
  if (v_asset.kind = 'image') is distinct from coalesce(v ->> 'mimeType' like 'image/%', false) then
    raise exception 'UPLOAD_REJECTED' using errcode = '22023', detail = 'a replacement must be the same kind of file';
  end if;

  perform set_config('app.trusted_rpc', 'on', true);
  update public.media_assets
     set path = v ->> 'path', mime_type = v ->> 'mimeType', size_bytes = (v ->> 'sizeBytes')::bigint,
         width = (v ->> 'width')::int, height = (v ->> 'height')::int, lqip = v ->> 'lqip', blurhash = v ->> 'blurhash',
         confirmed_at = coalesce(confirmed_at, now()), replaced_at = case when v_replace then now() else replaced_at end
   where id = v_asset.id
  returning * into v_asset;
  perform set_config('app.trusted_rpc', 'off', true);
  return jsonb_build_object('id', v_asset.id, 'path', v_asset.path, 'version', v_asset.version,
                            'replaced', v_replace, 'oldPath', case when v_replace then v_old_path end);
end $$;
revoke all on function public.confirm_media_asset(text, jsonb) from public, anon;
grant execute on function public.confirm_media_asset(text, jsonb) to authenticated;

-- Storage: an uploader may overwrite their own unchecked upload (with the processed file), and media
-- staff may remove objects that are not a checked asset's current file (failed uploads, replaced files).
create or replace function private.media_path_state(p_name text)
returns text language sql stable security definer set search_path = '' as $$
  select case when a.confirmed_at is not null then 'confirmed'
              when a.uploaded_by = (select auth.uid()) then 'pending:own'
              else 'pending' end
  from public.media_assets a where a.path = p_name
$$;
revoke all on function private.media_path_state(text) from public, anon, authenticated;
grant execute on function private.media_path_state(text) to authenticated;

drop policy media_update on storage.objects;
create policy media_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and ((select public.has_permission('media.edit')) or private.media_path_state(name) = 'pending:own'))
  with check (bucket_id = 'media' and ((select public.has_permission('media.edit')) or private.media_path_state(name) = 'pending:own'));
drop policy media_delete on storage.objects;
create policy media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (
    (select public.has_permission('media.delete')) or (select public.has_permission('trash.purge'))
    or (((select public.has_permission('media.create')) or (select public.has_permission('media.edit')))
        and coalesce(private.media_path_state(name), 'none') <> 'confirmed')));

-- ── Saving and status changes (spec §4.1) ─────────────────────────────────────────────────────────
-- Rebuilds media usages from the stored row and clears the working copy. Definer so an approver who
-- lacks .edit can publish an editor's changes; it re-checks that the caller may change the item.
create or replace function private.sync_content_side_tables(p_table text, p_id uuid, p_clear_draft boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_entity jsonb := private.content_entity(p_table);
  v_module text := v_entity ->> 'module';
  v_row jsonb;
begin
  if not (public.has_permission(v_module || '.edit') or public.has_permission(v_module || '.publish')
          or public.has_permission(v_module || '.approve')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  execute format('select to_jsonb(t) from public.%I t where t.id = $1', p_table) into v_row using p_id;
  if v_row is null then return; end if;

  delete from public.media_usages where entity_type = p_table and entity_id = p_id;
  insert into public.media_usages (media_id, entity_type, entity_id, field)
  select distinct m.id::uuid, p_table, p_id, m.field
  from (
    select v_row ->> (f ->> 'column') as id, f ->> 'field' as field
      from jsonb_array_elements(v_entity -> 'media') f where f ->> 'path' is null
    union all
    select x #>> '{}', f ->> 'field'
      from jsonb_array_elements(v_entity -> 'media') f,
           lateral jsonb_path_query(coalesce(v_row -> (f ->> 'column'), 'null'), (f ->> 'path')::jsonpath) x
     where f ->> 'path' is not null
  ) m
  where m.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  if p_clear_draft then
    delete from public.content_drafts where entity_type = v_module and entity_id = p_id;
  end if;
end $$;
revoke all on function private.sync_content_side_tables(text, uuid, boolean) from public, anon, authenticated;
grant execute on function private.sync_content_side_tables(text, uuid, boolean) to authenticated;

-- Applies a patch (usually the working copy) and/or a status change in one statement, with
-- optimistic concurrency (D3). Security invoker: RLS and the lifecycle trigger decide permissions.
-- ops: save · publish (p_publish_at in the future → scheduled) · unpublish · archive · submit ·
-- send_back · trash · restore (a taken address gets a numbered slug).
create or replace function public.save_content(
  p_table text, p_id uuid, p_version integer, p_patch jsonb default null,
  p_op text default 'save', p_publish_at timestamptz default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_entity jsonb := private.content_entity(p_table);
  v_keys text[] := '{}'::text[];
  v_old jsonb;
  v_new jsonb;
  v_status text;
  v_new_status text;
  v_publish_at timestamptz;
  v_set text := 'updated_at = now()';
  v_base_set text;
  v_attempt int := 1;
  k text;
begin
  if v_entity is null then
    raise exception 'VALIDATION' using errcode = '22023', detail = 'not a content table';
  end if;
  if p_op is null or p_op not in ('save', 'publish', 'unpublish', 'archive', 'submit', 'send_back', 'trash', 'restore') then
    raise exception 'VALIDATION' using errcode = '22023', detail = 'unknown operation';
  end if;
  if p_patch is not null then
    if jsonb_typeof(p_patch) <> 'object' then
      raise exception 'VALIDATION' using errcode = '22023', detail = 'patch must be an object';
    end if;
    select coalesce(array_agg(key), '{}'::text[]) into v_keys from jsonb_object_keys(p_patch) key;
    if exists (select 1 from unnest(v_keys) key
               where key <> all (array(select jsonb_array_elements_text(v_entity -> 'editable')))) then
      raise exception 'VALIDATION' using errcode = '22023', detail = 'field is not editable';
    end if;
  end if;

  execute format('select to_jsonb(t) from public.%I t where t.id = $1', p_table) into v_old using p_id;
  if v_old is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if (v_old ->> 'version')::int <> p_version then raise exception 'CONFLICT' using errcode = '40001'; end if;
  v_status := v_old ->> 'status';

  case p_op
    when 'publish' then
      v_new_status := case when p_publish_at > now() then 'scheduled' else 'published' end;
      v_publish_at := coalesce(p_publish_at,
        case when v_status = 'published' then (v_old ->> 'publish_at')::timestamptz else now() end);
    when 'unpublish' then v_new_status := 'draft'; v_publish_at := null;
    when 'archive' then v_new_status := 'archived'; v_publish_at := (v_old ->> 'publish_at')::timestamptz;
    when 'submit' then v_new_status := 'in_review'; v_publish_at := null;
    when 'send_back' then
      if v_status <> 'in_review' then raise exception 'VALIDATION' using errcode = '22023', detail = 'not in review'; end if;
      v_new_status := 'draft'; v_publish_at := null;
    else null;
  end case;

  foreach k in array v_keys loop
    v_set := v_set || format(', %1$I = r.%1$I', k);
  end loop;
  if v_new_status is not null then
    v_set := v_set || ', status = $3::public.content_status, publish_at = $4';
  end if;
  if p_op = 'trash' then v_set := v_set || ', deleted_at = now()';
  elsif p_op = 'restore' then v_set := v_set || ', deleted_at = null';
  end if;
  v_base_set := v_set;

  loop
    begin
      execute format('update public.%1$I t set %2$s from jsonb_populate_record(null::public.%1$I, $5) r
                       where t.id = $1 and t.version = $2 returning to_jsonb(t)', p_table, v_set)
        into v_new using p_id, p_version, v_new_status, v_publish_at, coalesce(p_patch, '{}'::jsonb);
      exit;
    exception when unique_violation then
      if p_op <> 'restore' or v_entity ->> 'slug_column' is null or v_attempt >= 20 then raise; end if;
      v_attempt := v_attempt + 1;
      v_set := v_base_set || format(', %I = %L', v_entity ->> 'slug_column',
                                    left(v_old ->> (v_entity ->> 'slug_column'), 115) || '-' || v_attempt);
    end;
  end loop;

  if v_new is null then
    -- Either someone saved first, or RLS refused the update.
    execute format('select (t.version = $2) from public.%I t where t.id = $1', p_table) into v_status using p_id, p_version;
    if v_status = 'true' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
    raise exception 'CONFLICT' using errcode = '40001';
  end if;

  if p_patch is not null then
    perform private.sync_content_side_tables(p_table, p_id, true);
  end if;

  return jsonb_build_object(
    'id', v_new ->> 'id', 'version', (v_new ->> 'version')::int, 'status', v_new ->> 'status',
    'publishAt', v_new ->> 'publish_at', 'deletedAt', v_new ->> 'deleted_at',
    'path', private.public_path(p_table, v_new), 'oldPath', private.public_path(p_table, v_old));
end $$;
revoke all on function public.save_content(text, uuid, integer, jsonb, text, timestamptz) from public, anon;
grant execute on function public.save_content(text, uuid, integer, jsonb, text, timestamptz) to authenticated;

-- Marks the working copy of a live item as waiting for approval, or clears that (approval workflow).
create or replace function public.request_review(p_table text, p_id uuid, p_submit boolean)
returns void language plpgsql set search_path = '' as $$
declare v_entity jsonb := private.content_entity(p_table); v_count int;
begin
  if v_entity is null then raise exception 'VALIDATION' using errcode = '22023'; end if;
  if p_submit and not public.has_permission((v_entity ->> 'module') || '.edit') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if not p_submit and not public.has_permission((v_entity ->> 'module') || '.approve') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  update public.content_drafts
     set submitted_at = case when p_submit then now() end,
         submitted_by = case when p_submit then (select auth.uid()) end
   where entity_type = v_entity ->> 'module' and entity_id = p_id;
  get diagnostics v_count = row_count;
  if v_count = 0 then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.request_review(text, uuid, boolean) from public, anon;
grant execute on function public.request_review(text, uuid, boolean) to authenticated;

-- ── Page tree ─────────────────────────────────────────────────────────────────────────────────────
-- Moves a page under a new parent (omitted/null = top level) at a 0-based position among its new siblings.
create or replace function public.move_page(p_id uuid, p_version integer, p_position integer, p_parent_id uuid default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.pages;
  v_new public.pages;
  v_ids uuid[];
  v_pos int;
begin
  if not public.has_permission('pages.edit') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select * into v_old from public.pages where id = p_id and deleted_at is null;
  if v_old.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if v_old.version <> p_version then raise exception 'CONFLICT' using errcode = '40001'; end if;

  select coalesce(array_agg(id order by nav_order, title), '{}') into v_ids
    from public.pages where parent_id is not distinct from p_parent_id and id <> p_id and deleted_at is null;
  v_pos := greatest(0, least(coalesce(p_position, 0), cardinality(v_ids)));
  v_ids := v_ids[1:v_pos] || p_id || v_ids[v_pos + 1:];

  update public.pages set parent_id = p_parent_id, nav_order = v_pos
   where id = p_id and version = p_version
  returning * into v_new;
  if v_new.id is null then raise exception 'CONFLICT' using errcode = '40001'; end if;

  update public.pages p set nav_order = o.ord - 1
    from unnest(v_ids) with ordinality as o (id, ord)
   where p.id = o.id and p.id <> p_id and p.nav_order is distinct from (o.ord - 1)::int;

  return jsonb_build_object('id', v_new.id, 'version', v_new.version, 'path', v_new.path, 'oldPath', v_old.path);
end $$;
revoke all on function public.move_page(uuid, integer, integer, uuid) from public, anon;
grant execute on function public.move_page(uuid, integer, integer, uuid) to authenticated;

-- ── Scheduled publishing (cron, spec §4.8) ───────────────────────────────────────────────────────
-- Returns [{table, id, path}] for what went live, so the route can refresh exactly those pages.
create or replace function public.publish_due()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e record;
  v_part jsonb;
  v_all jsonb := '[]'::jsonb;
begin
  for e in select table_name, module from private.content_entities order by table_name loop
    execute format(
      $q$with due as (
           update public.%1$I t set status = 'published'
            where t.status = 'scheduled' and t.publish_at <= now() and t.deleted_at is null
           returning t.id, private.public_path(%1$L, to_jsonb(t)) as path
         ), logged as (
           insert into public.activity_logs (source, action, entity_type, entity_id, summary)
           select 'cron', %2$L, %1$L, d.id::text, 'Published on schedule' from due d
         )
         select coalesce(jsonb_agg(jsonb_build_object('table', %1$L, 'id', d.id, 'path', d.path)), '[]'::jsonb)
           from due d$q$,
      e.table_name, e.module || '.publish')
    into v_part;
    v_all := v_all || v_part;
  end loop;
  return v_all;
end $$;
revoke all on function public.publish_due() from public, anon, authenticated;
grant execute on function public.publish_due() to service_role;

-- ── Names for "last edited by" (profiles are otherwise visible only to users.view) ────────────────
create or replace function public.profile_names(p_ids uuid[])
returns table (id uuid, full_name text) language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name from public.profiles p
   where p.id = any (p_ids[1:200])
     and exists (select 1 from public.profiles me where me.id = (select auth.uid()) and me.status = 'active')
$$;
revoke all on function public.profile_names(uuid[]) from public, anon;
grant execute on function public.profile_names(uuid[]) to authenticated;
