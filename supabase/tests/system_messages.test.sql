-- A message of the team (migration 20261230161730_system_messages) is read by the person it names, never
-- by the rest of their workspace, and the providers of a workspace by the hub alone. Runs with
-- `pnpm exec supabase test db`; everything is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(5);

insert into auth.users (id, email) values
    ('00000000-0000-0000-0000-00000000f301', 'sysmsg-admin@rerun.test'),
    ('00000000-0000-0000-0000-00000000f302', 'sysmsg-member@rerun.test');
insert into public.workspaces (id, icon_url, name) values (992003, '', 'System messages');
insert into public.users (id, workspace_id)
select id, 992003 from auth.users where email like 'sysmsg-%@rerun.test'
on conflict (id) do update set workspace_id = excluded.workspace_id;
insert into public.workspace_members (user_id, workspace_id, role, box_scope) values
    ('00000000-0000-0000-0000-00000000f301', 992003, 'admin', 'all'),
    ('00000000-0000-0000-0000-00000000f302', 992003, 'member', 'all');
insert into public.notifications (workspace_id, event, message, recipients) values
    (992003, 'system.message', 'answer', '{"00000000-0000-0000-0000-00000000f302": "workspace"}'),
    (992003, 'agent.notification', 'workspace-wide', '{}');
insert into public.workspace_ai_providers (workspace_id, providers) values (992003, '{antigravity}');

create function pg_temp.act_as(uid uuid) returns void language sql as $$
    select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-00000000f302');
select is((select count(*)::int from public.notifications where message = 'answer'), 1, 'the person reads the message sent to them');
select throws_ok('select providers from public.workspace_ai_providers', '42501', null, 'a member does not read the providers of a workspace');
select pg_temp.act_as('00000000-0000-0000-0000-00000000f301');
select is((select count(*)::int from public.notifications where message = 'answer'), 0, 'the admin of their workspace does not');
select is((select count(*)::int from public.notifications where message = 'workspace-wide'), 1, 'a notification of the workspace still reaches every member');
reset role;
select is((select providers from public.workspace_ai_providers where workspace_id = 992003), '{antigravity}'::text[], 'the hub reads them');

select * from finish();
rollback;
