-- API role privileges are stated by migration 20261201000100, not inherited from platform
-- defaults: hosted projects no longer grant them, so a missing grant must fail here, not in
-- production (visitors would get the "being prepared" page and staff could not sign in).
begin;
select plan(10);

select ok(has_table_privilege('anon', 'public.site_settings', 'select'),
  'visitors can read site settings (RLS decides the rows)');
select ok(has_table_privilege('anon', 'public.pages', 'select'),
  'visitors can read pages (RLS shows published ones only)');
select ok(has_table_privilege('authenticated', 'public.content_drafts', 'insert'),
  'staff can save working copies (RLS limits them to their own)');
select ok(has_table_privilege('service_role', 'public.pages', 'update'),
  'the publish job can update pages');
select ok(has_sequence_privilege('authenticated', 'public.activity_logs_id_seq', 'usage'),
  'staff actions can write activity log rows');
select ok(has_function_privilege('service_role', 'public.publish_due_content()', 'execute'),
  'the publish job can run publish_due_content');
select is(has_table_privilege('anon', 'public.pages', 'insert'), false,
  'visitors still cannot write pages directly');
select is(has_table_privilege('anon', 'public.media_assets', 'select'), false,
  'visitors still read media through column grants only');

-- Objects created by later migrations get the same privileges as on the local stack.
create function pg_temp.default_priv(p_type "char", p_role text, p_priv text) returns boolean
language sql as $$
  select exists (
    select 1 from pg_default_acl d
    join pg_namespace n on n.oid = d.defaclnamespace
    cross join lateral aclexplode(d.defaclacl) a
    where n.nspname = 'public' and d.defaclrole = 'postgres'::regrole and d.defaclobjtype = p_type
      and a.grantee = p_role::regrole and a.privilege_type = p_priv)
$$;
select ok(pg_temp.default_priv('r', 'anon', 'SELECT'),
  'new tables are readable by visitors (RLS still applies)');
select ok(pg_temp.default_priv('f', 'service_role', 'EXECUTE'),
  'new functions are executable by the server role');

select * from finish();
rollback;
