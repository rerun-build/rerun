-- The policies read the caller's id once per statement (migration 20261216093817): none calls
-- `auth.uid()` bare any more, and what each caller reads is what it read before. Runs with
-- `pnpm exec supabase test db`; everything is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(9);

select is(
    (select count(*)::int from pg_policies
        where schemaname in ('public', 'realtime')
            and (replace(coalesce(qual, ''), '( SELECT auth.uid() AS uid)', '') like '%auth.uid()%'
                or replace(coalesce(with_check, ''), '( SELECT auth.uid() AS uid)', '') like '%auth.uid()%')),
    0,
    'no policy reads auth.uid() for every row'
);

insert into auth.users (id, email) values
    ('00000000-0000-0000-0000-00000000a501', 'uid-owner@rerun.test'),
    ('00000000-0000-0000-0000-00000000a502', 'uid-teammate@rerun.test'),
    ('00000000-0000-0000-0000-00000000a503', 'uid-stranger@rerun.test');
insert into public.workspaces (id, icon_url, name) values (993001, '', 'Once per statement'), (993002, '', 'Somewhere else');
insert into public.users (id, workspace_id) values
    ('00000000-0000-0000-0000-00000000a501', 993001),
    ('00000000-0000-0000-0000-00000000a502', 993001),
    ('00000000-0000-0000-0000-00000000a503', 993002)
on conflict (id) do update set workspace_id = excluded.workspace_id;
insert into public.workspace_members (user_id, workspace_id, role, box_scope) values
    ('00000000-0000-0000-0000-00000000a501', 993001, 'admin', 'all'),
    ('00000000-0000-0000-0000-00000000a502', 993001, 'member', 'all'),
    ('00000000-0000-0000-0000-00000000a503', 993002, 'admin', 'all');
insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end, visibility) values
    ('00000000-0000-0000-0000-0000000a5101', 993001, 'Open', 0, 0, 3, 3, 'workspace');
insert into public.agents (id, workspace_id, space_id, name, col, "row") values
    ('00000000-0000-0000-0000-0000000a6101', 993001, '00000000-0000-0000-0000-0000000a5101', 'coworker', 1, 1);
insert into public.agents (id, workspace_id, kind, space_id, name, engine_agent_id) values
    ('00000000-0000-0000-0000-0000000a6102', 993001, 'foreman', null, 'Chief of Staff', 'foreman');
insert into public.sessions (id, agent_id, engine_session_id, owner_user_id) values
    ('00000000-0000-0000-0000-0000000a7101', '00000000-0000-0000-0000-0000000a6101', 'shared', null),
    ('00000000-0000-0000-0000-0000000a7102', '00000000-0000-0000-0000-0000000a6102', 'owners-own', '00000000-0000-0000-0000-00000000a501');
insert into public.notifications (workspace_id, agent_id, engine_agent_id, space_id, message, recipients) values
    (993001, '00000000-0000-0000-0000-0000000a6101', 'coworker', '00000000-0000-0000-0000-0000000a5101', 'coworker-notice', '{}'),
    (993001, '00000000-0000-0000-0000-0000000a6102', 'foreman', null, 'cos-to-owner', '{"00000000-0000-0000-0000-00000000a501": "yours"}'),
    (993001, null, null, null, 'workspace-notice', '{}');

create function pg_temp.act_as(uid uuid) returns void language sql as $$
    select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;

select pg_temp.act_as('00000000-0000-0000-0000-00000000a501');
select is((select count(*)::int from public.sessions where id in ('00000000-0000-0000-0000-0000000a7101', '00000000-0000-0000-0000-0000000a7102')), 2, 'the owner reads the shared conversation and its own');
select is((select count(*)::int from public.notifications where workspace_id = 993001), 3, 'the owner reads the Chief of Staff notice addressed to it, and the others');

select pg_temp.act_as('00000000-0000-0000-0000-00000000a502');
select is((select count(*)::int from public.sessions where id = '00000000-0000-0000-0000-0000000a7102'), 0, 'a teammate does not read a conversation another member owns');
select is((select count(*)::int from public.sessions where id = '00000000-0000-0000-0000-0000000a7101'), 1, 'a teammate reads the shared one');
select is((select array_agg(message order by message) from public.notifications where workspace_id = 993001), array['coworker-notice', 'workspace-notice'], 'a teammate does not read a Chief of Staff notice addressed to another');
select is((select count(*)::int from public.workspace_members where workspace_id = 993001), 1, 'a member reads its own membership only');

select pg_temp.act_as('00000000-0000-0000-0000-00000000a503');
select is((select count(*)::int from public.sessions where agent_id in ('00000000-0000-0000-0000-0000000a6101', '00000000-0000-0000-0000-0000000a6102')), 0, 'someone of another workspace reads none of its conversations');
select is((select count(*)::int from public.notifications where workspace_id = 993001), 0, 'nor any of its notifications');

select * from finish();
rollback;
