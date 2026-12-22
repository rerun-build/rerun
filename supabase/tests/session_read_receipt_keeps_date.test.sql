-- Marking a conversation read (20261222091701_session_read_receipt_keeps_date) keeps its date: the line
-- under a coworker (`coworker_previews`) and every list of conversations sort on `updated_at`, and a
-- thread read two weeks late must not come back as the latest one (RER-1565). Runs with
-- `pnpm exec supabase test db` on the local stack; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(10);

insert into public.workspaces (id, icon_url, name) values (993101, '', 'Read receipt');
insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end, visibility) values
    ('00000000-0000-0000-0000-0000000e5001', 993101, 'Open', 0, 0, 3, 3, 'workspace');
insert into public.agents (id, workspace_id, space_id, name, col, "row") values
    ('00000000-0000-0000-0000-0000000e6001', 993101, '00000000-0000-0000-0000-0000000e5001', 'read-receipt-agent', 1, 1);

-- The trigger only runs on update: the dates written here are the ones the rows keep until then.
insert into public.sessions (id, agent_id, engine_session_id, kind, title, status, created_at, updated_at, last_message, last_message_from, last_message_at) values
    ('00000000-0000-0000-0000-0000000e7001', '00000000-0000-0000-0000-0000000e6001', 'rr-old', 'thread', 'Old heads-up', 'awaiting_ack', now() - interval '14 days', now() - interval '14 days', 'Still nothing from them', 'agent', now() - interval '14 days'),
    ('00000000-0000-0000-0000-0000000e7002', '00000000-0000-0000-0000-0000000e6001', 'rr-new', 'thread', 'Latest', 'idle', now() - interval '2 hours', now() - interval '1 hour', 'Done', 'agent', now() - interval '1 hour'),
    ('00000000-0000-0000-0000-0000000e7003', '00000000-0000-0000-0000-0000000e6001', 'rr-failed', 'thread', 'Old error', 'error', now() - interval '10 days', now() - interval '10 days', null, null, null);

create function pg_temp.latest() returns uuid language sql as $$
    select session_id from public.coworker_previews(993101) where agent_id = '00000000-0000-0000-0000-0000000e6001';
$$;
create function pg_temp.age_of(p_id uuid) returns interval language sql as $$
    select now() - updated_at from public.sessions where id = p_id;
$$;

select is(pg_temp.latest(), '00000000-0000-0000-0000-0000000e7002'::uuid, 'the coworker shows its latest conversation');

-- What « Mark all as read » sends (stores/board/agent-writes.slice.ts, markSessionsHandled).
update public.sessions set status = 'idle'
where id in ('00000000-0000-0000-0000-0000000e7001', '00000000-0000-0000-0000-0000000e7003') and status in ('error', 'awaiting_ack');
select ok(pg_temp.age_of('00000000-0000-0000-0000-0000000e7001') >= interval '14 days', 'a heads-up marked read keeps its date');
select ok(pg_temp.age_of('00000000-0000-0000-0000-0000000e7003') >= interval '10 days', 'an error cleared keeps its date');
select is(pg_temp.latest(), '00000000-0000-0000-0000-0000000e7002'::uuid, 'the coworker still shows its latest conversation');

update public.sessions set status = 'working' where id = '00000000-0000-0000-0000-0000000e7003';
select is(pg_temp.age_of('00000000-0000-0000-0000-0000000e7003'), interval '0', 'a run starting again moves the conversation');

update public.sessions set status = 'awaiting_ack' where id = '00000000-0000-0000-0000-0000000e7003';
update public.sessions set status = 'idle', title = 'Renamed' where id = '00000000-0000-0000-0000-0000000e7003';
select is(pg_temp.age_of('00000000-0000-0000-0000-0000000e7003'), interval '0', 'a status set to idle with another change moves it');
-- `now()` holds still in a transaction: set aside, it no longer ties with the next one moved.
update public.sessions set archived_at = now() where id = '00000000-0000-0000-0000-0000000e7003';

update public.sessions set last_message = 'New reply', last_message_from = 'agent', last_message_at = now() where id = '00000000-0000-0000-0000-0000000e7001';
select is(pg_temp.age_of('00000000-0000-0000-0000-0000000e7001'), interval '0', 'a new message moves the conversation');
select is(pg_temp.latest(), '00000000-0000-0000-0000-0000000e7001'::uuid, 'and makes it the latest one');

update public.sessions set title = 'Renamed latest' where id = '00000000-0000-0000-0000-0000000e7002';
select is(pg_temp.age_of('00000000-0000-0000-0000-0000000e7002'), interval '0', 'any other write still moves it, as before');

-- Read from the enum, not copied: a new status that waits on someone fails here until the trigger knows it.
insert into public.sessions (agent_id, engine_session_id, kind, title, status, created_at, updated_at)
select '00000000-0000-0000-0000-0000000e6001', 'rr-enum-' || s, 'thread', s::text, s, now() - interval '7 days', now() - interval '7 days'
from unnest(enum_range(null::public.session_status)) s
where s not in ('idle', 'working');
update public.sessions set status = 'idle' where engine_session_id like 'rr-enum-%';
select is_empty($$ select title from public.sessions where engine_session_id like 'rr-enum-%' and updated_at = now() $$, 'every status that waits on someone, marked read, keeps its date');

select * from finish();
rollback;
