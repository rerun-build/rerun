-- A write of a conversation never writes its coworker's row (20270102094600_agent_status_not_kept):
-- Realtime checks each write of `agents` against every open tab of every workspace (RER-2168). What a
-- coworker is doing is read from its conversations. Runs with `pnpm exec supabase test db` on the local
-- stack; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(4);

insert into public.workspaces (id, icon_url, name) values (993001, '', 'Agent status');
insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end, visibility) values
    ('00000000-0000-0000-0000-0000000d5001', 993001, 'Open', 0, 0, 3, 3, 'workspace');
insert into public.agents (id, workspace_id, space_id, name, col, "row") values
    ('00000000-0000-0000-0000-0000000d6001', 993001, '00000000-0000-0000-0000-0000000d5001', 'status-agent', 1, 1);

-- A row version: it changes each time the row is written, whatever the write holds.
create function pg_temp.agent_version() returns tid language sql as $$
    select ctid from public.agents where id = '00000000-0000-0000-0000-0000000d6001';
$$;
create temp table created as select pg_temp.agent_version() as version;

insert into public.sessions (id, agent_id, engine_session_id, status) values
    ('00000000-0000-0000-0000-0000000d7001', '00000000-0000-0000-0000-0000000d6001', 'as-first', 'working');
select is(pg_temp.agent_version(), (select version from created), 'a conversation that opens working does not write its coworker');

update public.sessions set status = 'error' where id = '00000000-0000-0000-0000-0000000d7001';
select is(pg_temp.agent_version(), (select version from created), 'nor does one that fails');

update public.sessions set status = 'idle' where id = '00000000-0000-0000-0000-0000000d7001';
select is(pg_temp.agent_version(), (select version from created), 'nor does one that goes back to rest');

select hasnt_function('public', 'update_agent_status_from_sessions', 'nothing is left to write it');

select * from finish();
rollback;
