-- API role privileges, stated explicitly.
--
-- Supabase projects created since late 2026 no longer grant the Data API roles (anon,
-- authenticated, service_role) privileges on new objects in `public` by default; the local
-- stack still does. Our earlier migrations relied on those defaults, so on a new hosted project
-- every table read failed (visitors saw the "being prepared" page, staff could not sign in).
--
-- This migration restores exactly what a local `supabase db reset` produces: the same default
-- privileges for objects postgres creates later, and the same grants on every existing object.
-- RLS still decides which rows each role sees; column grants (media_assets) are untouched.
-- On the local stack it changes nothing.

-- Objects created by later migrations.
alter default privileges for role postgres in schema public grant select on tables to anon;
alter default privileges for role postgres in schema public
  grant select, insert, update, delete, truncate on tables to authenticated, service_role;
alter default privileges for role postgres in schema public
  grant usage, select, update on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant execute on functions to service_role;

-- Tables
grant select on table public.activity_logs to anon;
grant select, insert, update, delete on table public.activity_logs to authenticated;
grant select, insert, update, delete on table public.activity_logs to service_role;
grant select on table public.admission_form_versions to anon;
grant select, insert, update, delete on table public.admission_form_versions to authenticated;
grant select, insert, update, delete on table public.admission_form_versions to service_role;
grant select on table public.admission_forms to anon;
grant select, insert, update, delete on table public.admission_forms to authenticated;
grant select, insert, update, delete on table public.admission_forms to service_role;
grant select on table public.admission_info_requests to anon;
grant select, insert, update, delete on table public.admission_info_requests to authenticated;
grant select, insert, update, delete on table public.admission_info_requests to service_role;
grant select on table public.admission_intake_classes to anon;
grant select, insert, update, delete on table public.admission_intake_classes to authenticated;
grant select, insert, update, delete on table public.admission_intake_classes to service_role;
grant select on table public.admission_intakes to anon;
grant select, insert, update, delete on table public.admission_intakes to authenticated;
grant select, insert, update, delete on table public.admission_intakes to service_role;
grant select on table public.admission_notes to anon;
grant select, insert, update, delete on table public.admission_notes to authenticated;
grant select, insert, update, delete on table public.admission_notes to service_role;
grant select on table public.admission_status_history to anon;
grant select, insert, update, delete on table public.admission_status_history to authenticated;
grant select, insert, update, delete on table public.admission_status_history to service_role;
grant select on table public.admission_statuses to anon;
grant select, insert, update, delete on table public.admission_statuses to authenticated;
grant select, insert, update, delete on table public.admission_statuses to service_role;
grant select on table public.application_documents to anon;
grant select, insert, update, delete on table public.application_documents to authenticated;
grant select, insert, update, delete on table public.application_documents to service_role;
grant select on table public.application_medical to anon;
grant select, insert, update, delete on table public.application_medical to authenticated;
grant select, insert, update, delete on table public.application_medical to service_role;
grant select on table public.application_upload_sessions to anon;
grant select, insert, update, delete on table public.application_upload_sessions to authenticated;
grant select, insert, update, delete on table public.application_upload_sessions to service_role;
grant select on table public.applications to anon;
grant select, insert, update, delete on table public.applications to authenticated;
grant select, insert, update, delete on table public.applications to service_role;
grant select on table public.auth_admin_jobs to anon;
grant select, insert, update, delete on table public.auth_admin_jobs to authenticated;
grant select, insert, update, delete on table public.auth_admin_jobs to service_role;
grant select on table public.contact_messages to anon;
grant select, insert, update, delete on table public.contact_messages to authenticated;
grant select, insert, update, delete on table public.contact_messages to service_role;
grant select on table public.content_drafts to anon;
grant select, insert, update, delete on table public.content_drafts to authenticated;
grant select, insert, update, delete on table public.content_drafts to service_role;
grant select on table public.email_messages to anon;
grant select, insert, update, delete on table public.email_messages to authenticated;
grant select, insert, update, delete on table public.email_messages to service_role;
grant select on table public.email_suppressions to anon;
grant select, insert, update, delete on table public.email_suppressions to authenticated;
grant select, insert, update, delete on table public.email_suppressions to service_role;
grant select on table public.enquiry_notes to anon;
grant select, insert, update, delete on table public.enquiry_notes to authenticated;
grant select, insert, update, delete on table public.enquiry_notes to service_role;
grant select, insert, update, delete on table public.media_assets to authenticated;
grant select, insert, update, delete on table public.media_assets to service_role;
grant select on table public.media_usages to anon;
grant select, insert, update, delete on table public.media_usages to authenticated;
grant select, insert, update, delete on table public.media_usages to service_role;
grant select on table public.pages to anon;
grant select, insert, update, delete on table public.pages to authenticated;
grant select, insert, update, delete on table public.pages to service_role;
grant select on table public.permissions to anon;
grant select, insert, update, delete on table public.permissions to authenticated;
grant select, insert, update, delete on table public.permissions to service_role;
grant select on table public.profiles to anon;
grant select, insert, update, delete on table public.profiles to authenticated;
grant select, insert, update, delete on table public.profiles to service_role;
grant select on table public.redirects to anon;
grant select, insert, update, delete on table public.redirects to authenticated;
grant select, insert, update, delete on table public.redirects to service_role;
grant select on table public.retention_runs to anon;
grant select, insert, update, delete on table public.retention_runs to authenticated;
grant select, insert, update, delete on table public.retention_runs to service_role;
grant select on table public.role_permissions to anon;
grant select, insert, update, delete on table public.role_permissions to authenticated;
grant select, insert, update, delete on table public.role_permissions to service_role;
grant select on table public.roles to anon;
grant select, insert, update, delete on table public.roles to authenticated;
grant select, insert, update, delete on table public.roles to service_role;
grant select on table public.site_settings_private to anon;
grant select, insert, update, delete on table public.site_settings_private to authenticated;
grant select, insert, update, delete on table public.site_settings_private to service_role;
grant select on table public.site_settings to anon;
grant select, insert, update, delete on table public.site_settings to authenticated;
grant select, insert, update, delete on table public.site_settings to service_role;
grant select on table public.support_access_grants to anon;
grant select, insert, update, delete on table public.support_access_grants to authenticated;
grant select, insert, update, delete on table public.support_access_grants to service_role;
grant select on table public.user_roles to anon;
grant select, insert, update, delete on table public.user_roles to authenticated;
grant select, insert, update, delete on table public.user_roles to service_role;

-- Sequences
grant select, update, usage on sequence public.activity_logs_id_seq to anon;
grant select, update, usage on sequence public.activity_logs_id_seq to authenticated;
grant select, update, usage on sequence public.activity_logs_id_seq to service_role;

-- Functions
grant execute on function public.accept_invite(text) to service_role;
grant execute on function public.content_editors(text,uuid) to service_role;
grant execute on function public.get_dashboard_counts() to service_role;
grant execute on function public.latest_review_note(text,uuid) to service_role;
grant execute on function public.my_access() to service_role;
grant execute on function public.rate_limit_check_auth(jsonb,text) to service_role;
grant execute on function public.record_login() to service_role;
grant execute on function public.reorder_pages(uuid[],uuid) to service_role;
grant execute on function public.save_working_copy(text,uuid,integer,jsonb) to service_role;
grant execute on function public.staff_names(uuid[]) to service_role;
grant execute on function public.update_private_settings(jsonb,integer) to service_role;
grant execute on function public.update_site_settings(text,jsonb,integer) to service_role;
