-- « Mark as unread » (20261229203000_session_reads_marked_unread): the mark is stamped by the server,
-- any read erases it, and it belongs to the member who set it. Runs with `pnpm exec supabase test db`
-- on the local stack; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(8);

insert into auth.users (id, email) values
    ('00000000-0000-0000-0000-00000000f101', 'mu-ada@rerun.test'),
    ('00000000-0000-0000-0000-00000000f102', 'mu-grace@rerun.test');
insert into public.workspaces (id, icon_url, name) values (994101, '', 'Marked unread');
insert into public.users (id, workspace_id)
select id, 994101 from auth.users where email like 'mu-%@rerun.test'
on conflict (id) do update set workspace_id = excluded.workspace_id;
insert into public.workspace_members (user_id, workspace_id, role, box_scope) values
    ('00000000-0000-0000-0000-00000000f101', 994101, 'admin', 'all'),
    ('00000000-0000-0000-0000-00000000f102', 994101, 'member', 'all');
insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end, visibility) values
    ('00000000-0000-0000-0000-0000000f1001', 994101, 'Open', 0, 0, 3, 3, 'workspace');
insert into public.agents (id, workspace_id, space_id, name, col, "row") values
    ('00000000-0000-0000-0000-0000000f1a01', 994101, '00000000-0000-0000-0000-0000000f1001', 'mu-agent', 1, 1);
insert into public.sessions (id, agent_id, engine_session_id) values
    ('00000000-0000-0000-0000-0000000f1c01', '00000000-0000-0000-0000-0000000f1a01', 'mu-one'),
    ('00000000-0000-0000-0000-0000000f1c02', '00000000-0000-0000-0000-0000000f1a01', 'mu-two');

create function pg_temp.act_as(uid uuid) returns void language sql as $$
    select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
-- The two upserts the hub and the web send, as PostgREST writes them: only the columns of the payload.
create function pg_temp.mark(p_session uuid, p_user uuid, p_at timestamptz) returns void language sql as $$
    insert into public.session_reads (session_id, user_id, marked_unread_at) values (p_session, p_user, p_at)
    on conflict (session_id, user_id) do update set session_id = excluded.session_id, user_id = excluded.user_id, marked_unread_at = excluded.marked_unread_at;
$$;
create function pg_temp.read(p_session uuid, p_user uuid) returns void language sql as $$
    insert into public.session_reads (session_id, user_id) values (p_session, p_user)
    on conflict (session_id, user_id) do update set session_id = excluded.session_id, user_id = excluded.user_id;
$$;
create function pg_temp.mark_of(p_session uuid) returns timestamptz language sql as $$
    select marked_unread_at from public.session_reads where session_id = p_session;
$$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-00000000f101');

select pg_temp.mark('00000000-0000-0000-0000-0000000f1c01', '00000000-0000-0000-0000-00000000f101', '2020-01-01T00:00:00Z');
select ok(pg_temp.mark_of('00000000-0000-0000-0000-0000000f1c01') >= now(), 'a conversation never read takes the mark, on the server''s clock');

select pg_temp.read('00000000-0000-0000-0000-0000000f1c01', '00000000-0000-0000-0000-00000000f101');
select is(pg_temp.mark_of('00000000-0000-0000-0000-0000000f1c01'), null, 'a read that says nothing of the mark erases it');

select pg_temp.mark('00000000-0000-0000-0000-0000000f1c01', '00000000-0000-0000-0000-00000000f101', '2020-01-01T00:00:00Z');
select ok(pg_temp.mark_of('00000000-0000-0000-0000-0000000f1c01') >= now(), 'a conversation already read takes the mark');
select pg_temp.mark('00000000-0000-0000-0000-0000000f1c01', '00000000-0000-0000-0000-00000000f101', '2020-01-02T00:00:00Z');
select ok(pg_temp.mark_of('00000000-0000-0000-0000-0000000f1c01') >= now(), 'marked twice, it stays marked');

select pg_temp.read('00000000-0000-0000-0000-0000000f1c02', '00000000-0000-0000-0000-00000000f101');
select is(pg_temp.mark_of('00000000-0000-0000-0000-0000000f1c02'), null, 'a first read sets no mark');

select pg_temp.act_as('00000000-0000-0000-0000-00000000f102');
select is((select count(*)::int from public.session_reads), 0, 'a teammate does not see the mark');
select pg_temp.read('00000000-0000-0000-0000-0000000f1c01', '00000000-0000-0000-0000-00000000f102');
select throws_ok(
    $$ select pg_temp.mark('00000000-0000-0000-0000-0000000f1c02', '00000000-0000-0000-0000-00000000f101', now()) $$,
    '42501', null, 'nor sets one for somebody else'
);

select pg_temp.act_as('00000000-0000-0000-0000-00000000f101');
select ok(pg_temp.mark_of('00000000-0000-0000-0000-0000000f1c01') >= now(), 'the teammate reading it leaves the mark in place');

select * from finish();
rollback;
