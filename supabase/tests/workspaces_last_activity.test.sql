-- The last sign of life of a workspace (migration 20270102100000), which decides whether it may go to
-- sleep: one workspace per kind of signal. Runs with `pnpm exec supabase test db` on the local stack;
-- everything is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(20);

insert into public.workspaces (id, icon_url, name, created_at) select id, '', 'Quiet', '2026-01-01T00:00:00Z' from generate_series(990401, 990410) id;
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

insert into public.published_files (workspace_id, agent_id, slug, source_path, storage_key, content_type, size, public_url, last_visited_on) values (990405, '00000000-0000-0000-0000-0000000a1105', 'last-activity-test', 'page.html', 'last-activity-test/1/0', 'text/html', 1, '', '2026-05-02');
select is(pg_temp.last_of(990405), '2026-05-03T00:00:00Z'::timestamptz, 'a day someone opened a page it published counts until its end');

insert into public.agents (id, workspace_id, kind, space_id, name, engine_agent_id) values ('00000000-0000-0000-0000-0000000a1106', 990406, 'foreman', null, 'Chief of Staff', 'foreman');
insert into public.sessions (agent_id, owner_user_id, engine_session_id, created_at, updated_at) values ('00000000-0000-0000-0000-0000000a1106', '00000000-0000-0000-0000-0000000a1101', 'last-activity-foreman', '2026-05-03T00:00:00Z', '2026-05-03T00:00:00Z');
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

-- A busy workspace (RER-2059): a call used to read every conversation of every coworker to keep one date.
insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end) values ('00000000-0000-0000-0000-0000000a1130', 990410, 'Busy', 0, 0, 3, 3);
insert into public.agents (id, workspace_id, space_id, name, col, "row") values
    ('00000000-0000-0000-0000-0000000a1120', 990410, '00000000-0000-0000-0000-0000000a1130', 'First coworker', 1, 1),
    ('00000000-0000-0000-0000-0000000a1121', 990410, '00000000-0000-0000-0000-0000000a1130', 'Second coworker', 2, 1);

-- One conversation per number, the higher the older, one coworker after the other: the newest is the second one's.
create function pg_temp.conversations(first integer, last integer) returns void language sql as $$
    insert into public.sessions (agent_id, engine_session_id, created_at, updated_at)
    select ('00000000-0000-0000-0000-0000000a112' || n % 2)::uuid, 'last-activity-busy-' || n, at, at
    from generate_series(first, last) n, lateral (select '2026-05-12T00:00:00Z'::timestamptz - (n - 1) * interval '1 minute' as at) t;
$$;
-- The first call also reads the catalogs: the second one is measured.
create function pg_temp.blocks_read(workspace integer) returns bigint language plpgsql as $$
declare
    plan json;
begin
    for i in 1..2 loop
        execute format('explain (analyze, buffers, format json) select * from public.workspaces_last_activity(array[%s])', workspace) into plan;
    end loop;
    return (plan -> 0 -> 'Plan' ->> 'Shared Hit Blocks')::bigint + (plan -> 0 -> 'Plan' ->> 'Shared Read Blocks')::bigint;
end;
$$;
create temp table blocks (conversations integer, read bigint);

-- The planner needs the statistics a live database has: without them it picks its indexes blindly.
select pg_temp.conversations(1, 1000);
analyze public.sessions, public.agents;
insert into blocks values (1000, pg_temp.blocks_read(990410));
select pg_temp.conversations(1001, 4000);
analyze public.sessions, public.agents;
insert into blocks values (4000, pg_temp.blocks_read(990410));

select is(pg_temp.last_of(990410), '2026-05-12T00:00:00Z'::timestamptz, 'the newest conversation of all its coworkers');
select diag('blocks read: ' || string_agg(conversations || ' conversations, ' || read, '; ' order by conversations)) from blocks;
select cmp_ok(
    (select read from blocks where conversations = 4000), '<', (select read + 20 from blocks where conversations = 1000),
    'four times the conversations do not cost more blocks'
);

select is((select count(*) from public.workspaces_last_activity(array[990401, 990402])), 2::bigint, 'it answers for every workspace asked');
select is((select count(*) from public.workspaces_last_activity(array[]::integer[])), 0::bigint, 'and for no other');

select ok(not has_function_privilege('authenticated', 'public.workspaces_last_activity(integer[])', 'execute'), 'a member cannot read it');
select ok(not has_table_privilege('authenticated', 'public.workspace_held_signals', 'select'), 'nor what waits for a workspace');

select * from finish();
rollback;
