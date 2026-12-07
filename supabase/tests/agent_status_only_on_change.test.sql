-- The coworker's status follows its sessions (trigger `trg_session_status_to_agent`), and its row is
-- written only when that status changes (20261207100100_agent_status_only_on_change), locked but not
-- written while it is worked out (20261207100200_agent_status_lock). Runs with
-- `pnpm exec supabase test db` on the local stack; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(5);

insert into public.workspaces (id, icon_url, name) values (993001, '', 'Agent status');
insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end, visibility) values
    ('00000000-0000-0000-0000-0000000d5001', 993001, 'Open', 0, 0, 3, 3, 'workspace');
insert into public.agents (id, workspace_id, space_id, name, col, "row") values
    ('00000000-0000-0000-0000-0000000d6001', 993001, '00000000-0000-0000-0000-0000000d5001', 'status-agent', 1, 1);

-- A row version: it changes each time the row is written, whatever the write holds.
create function pg_temp.agent_version() returns tid language sql as $$
    select ctid from public.agents where id = '00000000-0000-0000-0000-0000000d6001';
$$;
create temp table versions (step text primary key, version tid);

insert into versions values ('before', pg_temp.agent_version());
insert into public.sessions (id, agent_id, engine_session_id, status) values
    ('00000000-0000-0000-0000-0000000d7001', '00000000-0000-0000-0000-0000000d6001', 'as-idle', 'idle');
select is(pg_temp.agent_version(), (select version from versions where step = 'before'), 'an idle session opened for an idle coworker does not write its row');

update public.sessions set status = 'working' where id = '00000000-0000-0000-0000-0000000d7001';
select is((select status::text from public.agents where id = '00000000-0000-0000-0000-0000000d6001'), 'working', 'a session that starts working sets its coworker to working');

insert into versions values ('working', pg_temp.agent_version());
update public.sessions set status = 'working' where id = '00000000-0000-0000-0000-0000000d7001';
insert into public.sessions (id, agent_id, engine_session_id, status) values
    ('00000000-0000-0000-0000-0000000d7002', '00000000-0000-0000-0000-0000000d6001', 'as-second', 'working');
select is(pg_temp.agent_version(), (select version from versions where step = 'working'), 'the same status written again, or a second working session, does not write its row');

update public.sessions set status = 'idle' where id = '00000000-0000-0000-0000-0000000d7001';
select is((select status::text from public.agents where id = '00000000-0000-0000-0000-0000000d6001'), 'working', 'it stays working while another session works');

update public.sessions set status = 'idle' where id = '00000000-0000-0000-0000-0000000d7002';
select is((select status::text from public.agents where id = '00000000-0000-0000-0000-0000000d6001'), 'idle', 'and rests once none does');

select * from finish();
rollback;
