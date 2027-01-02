-- unseen_runs (20261119094317_unseen_runs_by_recipient): the finished runs a member has not looked
-- at, one row per conversation, newest first, through the same access rules as the notifications
-- and sessions policies. Runs with `pnpm exec supabase test db` on the local stack; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(20);

-- An admin, a member scoped to `all`, a member scoped to `assigned` with no Box named to them.
insert into auth.users (id, email) values
    ('00000000-0000-0000-0000-00000000e001', 'ur-admin@rerun.test'),
    ('00000000-0000-0000-0000-00000000e002', 'ur-member@rerun.test'),
    ('00000000-0000-0000-0000-00000000e003', 'ur-assigned@rerun.test');
insert into public.workspaces (id, icon_url, name) values (990101, '', 'Unseen runs'), (990102, '', 'Someone else');
insert into public.users (id, workspace_id)
select id, 990101 from auth.users where email like 'ur-%@rerun.test'
on conflict (id) do update set workspace_id = excluded.workspace_id;
insert into public.workspace_members (user_id, workspace_id, role, box_scope) values
    ('00000000-0000-0000-0000-00000000e001', 990101, 'admin', 'all'),
    ('00000000-0000-0000-0000-00000000e002', 990101, 'member', 'all'),
    ('00000000-0000-0000-0000-00000000e003', 990101, 'member', 'assigned');
insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end, visibility) values
    ('00000000-0000-0000-0000-0000000f0001', 990101, 'Open', 0, 0, 3, 3, 'workspace'),
    ('00000000-0000-0000-0000-0000000f0002', 990101, 'Closed', 4, 0, 7, 3, 'restricted'),
    ('00000000-0000-0000-0000-0000000f0003', 990102, 'Theirs', 0, 0, 3, 3, 'workspace');
insert into public.agents (id, workspace_id, space_id, name, col, "row") values
    ('00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', 'open-agent', 1, 1),
    ('00000000-0000-0000-0000-0000000a0e02', 990101, '00000000-0000-0000-0000-0000000f0002', 'closed-agent', 1, 1),
    ('00000000-0000-0000-0000-0000000a0e03', 990102, '00000000-0000-0000-0000-0000000f0003', 'their-agent', 1, 1);
insert into public.sessions (id, agent_id, engine_session_id) values
    ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000a0e01', 'ur-twice'),
    ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000a0e01', 'ur-never-read'),
    ('00000000-0000-0000-0000-00000000c003', '00000000-0000-0000-0000-0000000a0e01', 'ur-read-after'),
    ('00000000-0000-0000-0000-00000000c004', '00000000-0000-0000-0000-0000000a0e02', 'ur-closed'),
    ('00000000-0000-0000-0000-00000000c005', '00000000-0000-0000-0000-0000000a0e01', 'ur-no-recipients'),
    ('00000000-0000-0000-0000-00000000c006', '00000000-0000-0000-0000-0000000a0e01', 'ur-member-only'),
    ('00000000-0000-0000-0000-00000000c007', '00000000-0000-0000-0000-0000000a0e03', 'ur-theirs'),
    ('00000000-0000-0000-0000-00000000c008', '00000000-0000-0000-0000-0000000a0e01', 'ur-three-weeks'),
    ('00000000-0000-0000-0000-00000000c009', '00000000-0000-0000-0000-0000000a0e01', 'ur-two-weeks');
-- The routine's name the session keeps, for a one-off whose schedule deleted itself after its run.
update public.sessions set automation_name = 'Daily digest' where id = '00000000-0000-0000-0000-00000000c001';

-- Times are relative to now(), the transaction's start, so they all fall after the floor the
-- function carries, except the one placed before it on purpose.
create function pg_temp.done(session_engine_id text, agent uuid, workspace integer, space uuid, recipients jsonb, at timestamptz, message text, metadata jsonb default null, kind public.notification_kind default 'done')
returns void language sql as $$
    insert into public.notifications (workspace_id, agent_id, space_id, engine_session_id, kind, recipients, created_at, message, metadata)
    values (workspace, agent, space, session_engine_id, kind, recipients, at, message, metadata);
$$;
select pg_temp.done('ur-twice', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', '{"00000000-0000-0000-0000-00000000e001": "owner", "00000000-0000-0000-0000-00000000e002": "member"}', now() + interval '1 minute', 'first');
select pg_temp.done('ur-twice', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', '{"00000000-0000-0000-0000-00000000e001": "owner", "00000000-0000-0000-0000-00000000e002": "member"}', now() + interval '2 minutes', 'second', '{"scheduleSlug": "daily"}');
select pg_temp.done('ur-twice', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', '{"00000000-0000-0000-0000-00000000e001": "owner"}', now() + interval '9 minutes', 'a question, not a finished run', null, 'info');
select pg_temp.done('ur-never-read', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', '{"00000000-0000-0000-0000-00000000e001": "owner", "00000000-0000-0000-0000-00000000e002": "member"}', now() + interval '3 minutes', 'never read');
select pg_temp.done('ur-read-after', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', '{"00000000-0000-0000-0000-00000000e001": "owner", "00000000-0000-0000-0000-00000000e002": "member"}', now() + interval '1 minute', 'read since');
select pg_temp.done('ur-closed', '00000000-0000-0000-0000-0000000a0e02', 990101, '00000000-0000-0000-0000-0000000f0002', '{"00000000-0000-0000-0000-00000000e001": "owner", "00000000-0000-0000-0000-00000000e002": "member"}', now() + interval '4 minutes', 'in a closed Box');
select pg_temp.done('ur-no-recipients', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', null, now() + interval '5 minutes', 'from before recipients existed');
select pg_temp.done('ur-member-only', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', '{"00000000-0000-0000-0000-00000000e002": "member"}', now() + interval '30 seconds', 'for the member alone');
select pg_temp.done('ur-member-only', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', '{"00000000-0000-0000-0000-00000000e001": "owner"}',
    substring(pg_get_functiondef('public.unseen_runs(integer)'::regprocedure) from 'coalesce\(r\.seen_at, ''([^'']+)''::timestamp')::timestamptz - interval '1 day', 'before the floor');
-- Two conversations the admin last opened a month ago, each with a run finished since: a run counts
-- as unseen for 14 days (20261207100000_unseen_runs_bounded).
select pg_temp.done('ur-three-weeks', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', '{"00000000-0000-0000-0000-00000000e001": "owner"}', now() - interval '20 days', 'finished three weeks ago');
select pg_temp.done('ur-two-weeks', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', '{"00000000-0000-0000-0000-00000000e001": "owner"}', now() - interval '13 days', 'finished under two weeks ago');
select pg_temp.done('ur-theirs', '00000000-0000-0000-0000-0000000a0e03', 990102, '00000000-0000-0000-0000-0000000f0003', '{"00000000-0000-0000-0000-00000000e001": "owner"}', now() + interval '6 minutes', 'another workspace');

-- The admin looked at `ur-read-after` after its run finished. The trigger stamps every read with
-- now(); it is held off to place this one in the future.
alter table public.session_reads disable trigger session_reads_stamp_seen_at;
insert into public.session_reads (session_id, user_id, seen_at) values
    ('00000000-0000-0000-0000-00000000c003', '00000000-0000-0000-0000-00000000e001', now() + interval '5 minutes'),
    ('00000000-0000-0000-0000-00000000c008', '00000000-0000-0000-0000-00000000e001', now() - interval '30 days'),
    ('00000000-0000-0000-0000-00000000c009', '00000000-0000-0000-0000-00000000e001', now() - interval '30 days');
alter table public.session_reads enable trigger session_reads_stamp_seen_at;

create function pg_temp.act_as(uid uuid) returns void language sql as $$
    select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;

select pg_temp.act_as('00000000-0000-0000-0000-00000000e001');
select results_eq(
    $$ select session_id from public.unseen_runs(990101) $$,
    $$ values ('00000000-0000-0000-0000-00000000c004'::uuid), ('00000000-0000-0000-0000-00000000c002'::uuid), ('00000000-0000-0000-0000-00000000c001'::uuid), ('00000000-0000-0000-0000-00000000c009'::uuid) $$,
    'admin: one row per unread conversation, newest first, closed Box included; read since, unaddressed and before the floor left out'
);
select is((select count(*)::int from public.unseen_runs(990101) where session_id = '00000000-0000-0000-0000-00000000c008'), 0, 'a run finished more than 14 days ago no longer counts as unseen, even unopened since');
select results_eq(
    $$ select run_count, message, slug, automation_name from public.unseen_runs(990101) where session_id = '00000000-0000-0000-0000-00000000c001' $$,
    $$ values (2, 'second', 'daily', 'Daily digest') $$,
    'two finished runs of one conversation: counted together, the latest one speaks, a question is not a run, the routine keeps its name'
);
select is((select count(*)::int from public.unseen_runs(990102)), 0, 'a workspace the caller does not belong to gives nothing, even addressed to them');

select pg_temp.act_as('00000000-0000-0000-0000-00000000e002');
select results_eq(
    $$ select session_id from public.unseen_runs(990101) $$,
    $$ values ('00000000-0000-0000-0000-00000000c002'::uuid), ('00000000-0000-0000-0000-00000000c001'::uuid), ('00000000-0000-0000-0000-00000000c003'::uuid), ('00000000-0000-0000-0000-00000000c006'::uuid) $$,
    'member (all): what the admin read is still news to them, the closed Box is not theirs'
);

select pg_temp.act_as('00000000-0000-0000-0000-00000000e003');
select is((select count(*)::int from public.unseen_runs(990101)), 0, 'member (assigned) with no Box: nothing');

select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.unseen_runs(990101)), 0, 'no token: nothing');

-- A read recorded through the policy hides the conversation as soon as nothing finished after it.
select pg_temp.act_as('00000000-0000-0000-0000-00000000e002');
reset role;
update public.notifications set created_at = now() - interval '1 second' where engine_session_id = 'ur-member-only' and message = 'for the member alone';
set local role authenticated;
insert into public.session_reads (session_id, user_id) values ('00000000-0000-0000-0000-00000000c006', '00000000-0000-0000-0000-00000000e002');
select is((select count(*)::int from public.unseen_runs(990101) where session_id = '00000000-0000-0000-0000-00000000c006'), 0, 'reading a conversation clears it');
select is((select count(*)::int from public.unseen_runs(990101)), 3, 'and only it');

reset role;
-- A conversation whose coworker moved from the open Box to the closed one: each run keeps the Box it
-- finished in, and a member hears of the last run they may see, counted without the others.
select pg_temp.done('ur-no-recipients', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', '{"00000000-0000-0000-0000-00000000e001": "owner", "00000000-0000-0000-0000-00000000e002": "member"}', now() + interval '6 minutes', 'before the move');
select pg_temp.done('ur-no-recipients', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0002', '{"00000000-0000-0000-0000-00000000e001": "owner", "00000000-0000-0000-0000-00000000e002": "member"}', now() + interval '7 minutes', 'after the move');
insert into public.space_members (space_id, user_id, workspace_id, access) values ('00000000-0000-0000-0000-0000000f0002', '00000000-0000-0000-0000-00000000e003', 990101, 'use');
select pg_temp.done('ur-closed', '00000000-0000-0000-0000-0000000a0e02', 990101, '00000000-0000-0000-0000-0000000f0002', '{"00000000-0000-0000-0000-00000000e003": "member"}', now() + interval '8 minutes', 'for the one named on the closed Box');
select pg_temp.done('ur-never-read', '00000000-0000-0000-0000-0000000a0e01', 990101, '00000000-0000-0000-0000-0000000f0001', '{"00000000-0000-0000-0000-00000000e003": "member"}', now() + interval '8 minutes', 'in a Box they are not named on');

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-00000000e002');
select results_eq(
    $$ select message, run_count from public.unseen_runs(990101) where session_id = '00000000-0000-0000-0000-00000000c005' $$,
    $$ values ('before the move', 1) $$,
    'a last run in a Box the member cannot see: the one before it speaks, alone in the count'
);
select pg_temp.act_as('00000000-0000-0000-0000-00000000e001');
select results_eq(
    $$ select message, run_count from public.unseen_runs(990101) where session_id = '00000000-0000-0000-0000-00000000c005' $$,
    $$ values ('after the move', 2) $$,
    'the admin sees both runs'
);
select pg_temp.act_as('00000000-0000-0000-0000-00000000e003');
select results_eq(
    $$ select session_id, message from public.unseen_runs(990101) $$,
    $$ values ('00000000-0000-0000-0000-00000000c004'::uuid, 'for the one named on the closed Box') $$,
    'member (assigned): the runs of the Box they are named on, and no other'
);
reset role;

-- A busy workspace (RER-1957): a call used to read the whole history before it kept 500 conversations.
insert into public.workspaces (id, icon_url, name) values (990103, '', 'Busy');
insert into public.workspace_members (user_id, workspace_id, role, box_scope) values ('00000000-0000-0000-0000-00000000e001', 990103, 'admin', 'all');
insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end, visibility) values ('00000000-0000-0000-0000-0000000f0004', 990103, 'Busy', 0, 0, 3, 3, 'workspace');
insert into public.agents (id, workspace_id, space_id, name, col, "row") values ('00000000-0000-0000-0000-0000000a0e04', 990103, '00000000-0000-0000-0000-0000000f0004', 'busy-agent', 1, 1);

-- One unread conversation per number, the higher the older.
create function pg_temp.unread_conversations(first integer, last integer) returns void language sql as $$
    insert into public.sessions (agent_id, engine_session_id)
    select '00000000-0000-0000-0000-0000000a0e04', 'ur-busy-' || n from generate_series(first, last) n;
    insert into public.notifications (workspace_id, agent_id, space_id, engine_session_id, kind, recipients, created_at, message)
    select 990103, '00000000-0000-0000-0000-0000000a0e04', '00000000-0000-0000-0000-0000000f0004', 'ur-busy-' || n, 'done', '{"00000000-0000-0000-0000-00000000e001": "owner"}', now() + interval '1 day' - n * interval '1 second', 'run ' || n
    from generate_series(first, last) n;
$$;
-- The first call also reads the catalogs: the second one is measured.
create function pg_temp.blocks_read(workspace integer) returns bigint language plpgsql as $$
declare
    plan json;
begin
    for i in 1..2 loop
        execute format('explain (analyze, buffers, format json) select * from public.unseen_runs(%s)', workspace) into plan;
    end loop;
    return (plan -> 0 -> 'Plan' ->> 'Shared Hit Blocks')::bigint + (plan -> 0 -> 'Plan' ->> 'Shared Read Blocks')::bigint;
end;
$$;
-- The planner needs the statistics a live database has: without them it picks its indexes blindly.
create function pg_temp.refresh_statistics() returns void language plpgsql as $$
begin
    analyze public.notifications;
    analyze public.sessions;
end;
$$;
create temp table blocks (conversations integer, read bigint);
grant all on blocks to authenticated;

select pg_temp.unread_conversations(1, 1000);
select pg_temp.refresh_statistics();
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-00000000e001');
insert into blocks values (1000, pg_temp.blocks_read(990103));
reset role;
select pg_temp.unread_conversations(1001, 4000);
select pg_temp.refresh_statistics();
set local role authenticated;
insert into blocks values (4000, pg_temp.blocks_read(990103));
select results_eq(
    $$ select message from public.unseen_runs(990103) $$,
    $$ select 'run ' || n from generate_series(1, 500) n $$,
    'past 500 unread conversations: the 500 newest, newest first'
);
select is((select count(*)::int from public.unseen_runs(990103) where run_count <> 1), 0, 'each counted once');
select diag('blocks read: ' || string_agg(conversations || ' conversations, ' || read, '; ' order by conversations)) from blocks;
select cmp_ok(
    (select read from blocks where conversations = 4000), '<', (select read * 3 / 2 from blocks where conversations = 1000),
    'four times the history does not cost more blocks'
);
reset role;

-- One conversation nobody opens while its routine keeps running: looking for a later run at each run
-- cost the square of its unread runs.
insert into public.workspaces (id, icon_url, name) values (990104, '', 'One long conversation');
insert into public.workspace_members (user_id, workspace_id, role, box_scope) values ('00000000-0000-0000-0000-00000000e001', 990104, 'admin', 'all');
insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end, visibility) values ('00000000-0000-0000-0000-0000000f0005', 990104, 'Long', 0, 0, 3, 3, 'workspace');
insert into public.agents (id, workspace_id, space_id, name, col, "row") values ('00000000-0000-0000-0000-0000000a0e05', 990104, '00000000-0000-0000-0000-0000000f0005', 'long-agent', 1, 1);
insert into public.sessions (agent_id, engine_session_id) values ('00000000-0000-0000-0000-0000000a0e05', 'ur-long');

-- The higher the number, the newer the run.
create function pg_temp.unread_runs(first integer, last integer) returns void language sql as $$
    insert into public.notifications (workspace_id, agent_id, space_id, engine_session_id, kind, recipients, created_at, message)
    select 990104, '00000000-0000-0000-0000-0000000a0e05', '00000000-0000-0000-0000-0000000f0005', 'ur-long', 'done', '{"00000000-0000-0000-0000-00000000e001": "owner"}', now() + n * interval '1 second', 'run ' || n
    from generate_series(first, last) n;
$$;
create temp table long_blocks (runs integer, read bigint);
grant all on long_blocks to authenticated;

select pg_temp.unread_runs(1, 1000);
select pg_temp.refresh_statistics();
set local role authenticated;
insert into long_blocks values (1000, pg_temp.blocks_read(990104));
reset role;
select pg_temp.unread_runs(1001, 4000);
select pg_temp.refresh_statistics();
set local role authenticated;
insert into long_blocks values (4000, pg_temp.blocks_read(990104));
select results_eq(
    $$ select message from public.unseen_runs(990104) $$,
    $$ values ('run 4000') $$,
    'thousands of unread runs in one conversation: one row, the latest one speaks'
);
select is((select run_count from public.unseen_runs(990104)), 4000, 'and all of them are counted');
select diag('blocks read: ' || string_agg(runs || ' runs, ' || read, '; ' order by runs)) from long_blocks;
select cmp_ok(
    (select read from long_blocks where runs = 4000), '<', (select read * 6 from long_blocks where runs = 1000),
    'four times the runs of one conversation cost about four times the blocks, not sixteen'
);
reset role;

-- Counting the runs of one conversation read every notification of its coworker, once per conversation told
-- (RER-2169). Postgres only picks that plan when it takes a conversation for more notifications than it has
-- and a coworker for far fewer, as in production: both estimates are set by hand, with the page cost of
-- production, and the first one higher than there because this table is small. Without them the slow version
-- passes too. The blocks hide that plan, the index entries do not.
set local random_page_cost = 1.1;
alter table public.notifications alter column engine_session_id set (n_distinct = -0.05);
alter table public.notifications alter column agent_id set (n_distinct = 44);
select pg_temp.refresh_statistics();
create function pg_temp.index_entries_read(workspace integer) returns bigint language plpgsql as $$
declare
    entries_before bigint;
    entries_after bigint;
begin
    select sum(pg_stat_get_xact_tuples_returned(indexrelid)) into entries_before from pg_index where indrelid = 'public.notifications'::regclass;
    perform * from public.unseen_runs(workspace);
    select sum(pg_stat_get_xact_tuples_returned(indexrelid)) into entries_after from pg_index where indrelid = 'public.notifications'::regclass;
    return entries_after - entries_before;
end;
$$;
create temp table entries (read bigint);
grant all on entries to authenticated;
set local role authenticated;
insert into entries values (pg_temp.index_entries_read(990103));
select diag('index entries read: ' || read) from entries;
select cmp_ok((select read from entries), '<', 10000::bigint, 'the runs of a conversation are counted without reading the history of its coworker');
reset role;

select ok(not has_function_privilege('anon', 'public.unseen_runs(integer)', 'execute'), 'a visitor without an account cannot call it');

select * from finish();
rollback;
