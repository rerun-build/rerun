-- The last sign of life of a workspace (migration 20261230010000), which decides whether it may go to
-- sleep: one workspace per kind of signal. Runs with `pnpm exec supabase test db` on the local stack;
-- everything is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(17);

insert into public.workspaces (id, icon_url, name, created_at) select id, '', 'Quiet', '2026-01-01T00:00:00Z' from generate_series(990401, 990409) id;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000a1101', 'last-activity@rerun.test');
insert into public.users (id, workspace_id) values ('00000000-0000-0000-0000-0000000a1101', 990402)
on conflict (id) do update set workspace_id = excluded.workspace_id;

create function pg_temp.last_of(id integer) returns timestamptz language sql as $$
    select last_activity_at from public.workspaces_last_activity(array[id])
$$;

select is(pg_temp.last_of(990401), '2026-01-01T00:00:00Z'::timestamptz, 'a workspace nobody ever used counts from its creation');

update public.workspaces set first_paid_at = '2026-02-01T00:00:00Z' where id = 990401;
select is(pg_temp.last_of(990401), '2026-02-01T00:00:00Z'::timestamptz, 'a first payment');

insert into public.workspace_members (user_id, workspace_id, role, created_at) values ('00000000-0000-0000-0000-0000000a1101', 990402, 'admin', '2026-03-01T00:00:00Z');
select is(pg_temp.last_of(990402), '2026-03-01T00:00:00Z'::timestamptz, 'a member who joined');

insert into public.user_active_days (user_id, workspace_id, day) values ('00000000-0000-0000-0000-0000000a1101', 990403, '2026-12-20');
select is(pg_temp.last_of(990403), '2026-12-21T00:00:00Z'::timestamptz, 'a day in the app counts until its end');

insert into public.workspace_archives (workspace_id, reason, status, object_key, source_box, source_host_name, restored_at) values (990404, 'inactivity', 'restored', 'asleep/990404/test', 'test', 'test', '2026-05-01T00:00:00Z');
select is(pg_temp.last_of(990404), '2026-05-01T00:00:00Z'::timestamptz, 'a workspace just back does not fall asleep again');

insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end) values ('00000000-0000-0000-0000-0000000a1125', 990405, 'Quiet', 0, 0, 3, 3);
insert into public.agents (id, workspace_id, space_id, name, col, "row") values ('00000000-0000-0000-0000-0000000a1105', 990405, '00000000-0000-0000-0000-0000000a1125', 'Quiet coworker', 1, 1);
insert into public.sessions (agent_id, engine_session_id, created_at, updated_at) values ('00000000-0000-0000-0000-0000000a1105', 'last-activity-test', '2026-05-02T00:00:00Z', '2026-05-02T00:00:00Z');
select is(pg_temp.last_of(990405), '2026-05-02T00:00:00Z'::timestamptz, 'a conversation with a coworker, a routine included');

insert into public.foreman_conversations (user_id, workspace_id, created_at, updated_at) values ('00000000-0000-0000-0000-0000000a1101', 990406, '2026-05-03T00:00:00Z', '2026-05-03T00:00:00Z');
select is(pg_temp.last_of(990406), '2026-05-03T00:00:00Z'::timestamptz, 'a conversation with the Chief of Staff');

insert into public.rerun_usage_events (workspace_id, model, created_at) values (990407, 'test', '2026-05-04T00:00:00Z');
select is(pg_temp.last_of(990407), '2026-05-04T00:00:00Z'::timestamptz, 'a model that ran');

insert into public.api_keys (workspace_id, name, key_hash, key_prefix, last_used_at) values (990408, 'test', 'last-activity-test', 'test', '2026-05-05T00:00:00Z');
select is(pg_temp.last_of(990408), '2026-05-05T00:00:00Z'::timestamptz, 'a call with an API key');

insert into public.remote_computers (workspace_id, handle, name, os, token_hash, last_seen_at) values (990409, 'quiet', 'Quiet', 'mac', 'last-activity-test', '2026-05-06T00:00:00Z');
select is(pg_temp.last_of(990409), '2026-05-06T00:00:00Z'::timestamptz, 'a linked computer');

insert into public.app_build_days (user_id, platform, build, version, day) values ('00000000-0000-0000-0000-0000000a1101', 'ios', 1, '1.0.0', '2026-05-07');
select is(pg_temp.last_of(990402), '2026-05-08T00:00:00Z'::timestamptz, 'a day of a member in the mobile app');

insert into public.user_presence (user_id, last_seen_at) values ('00000000-0000-0000-0000-0000000a1101', '2026-05-09T00:00:00Z');
select is(pg_temp.last_of(990402), '2026-05-09T00:00:00Z'::timestamptz, 'a member with a tab open');

insert into auth.sessions (id, user_id, created_at, refreshed_at) values ('00000000-0000-0000-0000-0000000a1110', '00000000-0000-0000-0000-0000000a1101', '2026-05-10T00:00:00Z', '2026-05-11T00:00:00');
select is(pg_temp.last_of(990402), case when now() < '2027-01-16T00:00:00Z' then '2026-05-11T00:00:00Z' else '2026-05-09T00:00:00Z' end::timestamptz, 'a sign-in still refreshed, until the days of the web app cover a month');

select is((select count(*) from public.workspaces_last_activity(array[990401, 990402])), 2::bigint, 'it answers for every workspace asked');
select is((select count(*) from public.workspaces_last_activity(array[]::integer[])), 0::bigint, 'and for no other');

select ok(not has_function_privilege('authenticated', 'public.workspaces_last_activity(integer[])', 'execute'), 'a member cannot read it');
select ok(not has_table_privilege('authenticated', 'public.workspace_held_signals', 'select'), 'nor what waits for a workspace');

select * from finish();
rollback;
