-- What the admin's usage page counts per status (20270102094500_coworker_counts_by_status): the same
-- order as `computeAgentStatus` of apps/ui/lib/board/types.ts. Compared with the counts before the rows
-- of this test, which the seed also fills. Runs with `pnpm exec supabase test db`; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(3);

create temp table before as select * from public.coworker_counts_by_status();

insert into public.workspaces (id, icon_url, name) values (995901, '', 'Counted');
insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end, visibility) values
    ('00000000-0000-0000-0000-000000195901', 995901, 'Open', 0, 0, 3, 3, 'workspace');
insert into public.agents (id, workspace_id, space_id, name, col, "row", status, disabled_at) values
    ('00000000-0000-0000-0000-0000001959a1', 995901, '00000000-0000-0000-0000-000000195901', 'busy', 1, 1, 'idle', null),
    ('00000000-0000-0000-0000-0000001959a2', 995901, '00000000-0000-0000-0000-000000195901', 'asking', 2, 1, 'idle', null),
    ('00000000-0000-0000-0000-0000001959a3', 995901, '00000000-0000-0000-0000-000000195901', 'failed', 3, 1, 'idle', null),
    ('00000000-0000-0000-0000-0000001959a4', 995901, '00000000-0000-0000-0000-000000195901', 'resting', 1, 2, 'working', null),
    ('00000000-0000-0000-0000-0000001959a5', 995901, '00000000-0000-0000-0000-000000195901', 'never-spoke', 2, 2, 'working', null),
    ('00000000-0000-0000-0000-0000001959a6', 995901, '00000000-0000-0000-0000-000000195901', 'switched-off', 3, 2, 'idle', now());
insert into public.agents (id, workspace_id, kind, space_id, name, engine_agent_id) values
    ('00000000-0000-0000-0000-0000001959f1', 995901, 'foreman', null, 'Chief of Staff', 'foreman');
insert into public.sessions (agent_id, engine_session_id, status) values
    ('00000000-0000-0000-0000-0000001959a1', 'ccs-1', 'error'),
    ('00000000-0000-0000-0000-0000001959a1', 'ccs-2', 'awaiting_question'),
    ('00000000-0000-0000-0000-0000001959a1', 'ccs-3', 'working'),
    ('00000000-0000-0000-0000-0000001959a2', 'ccs-4', 'error'),
    ('00000000-0000-0000-0000-0000001959a2', 'ccs-5', 'awaiting_ack'),
    ('00000000-0000-0000-0000-0000001959a3', 'ccs-6', 'error'),
    ('00000000-0000-0000-0000-0000001959a3', 'ccs-7', 'idle'),
    ('00000000-0000-0000-0000-0000001959a4', 'ccs-8', 'idle'),
    ('00000000-0000-0000-0000-0000001959a6', 'ccs-9', 'working'),
    ('00000000-0000-0000-0000-0000001959f1', 'ccs-10', 'working');

select results_eq(
    $$ select a.status::text, (a.coworkers - coalesce(b.coworkers, 0))::int
       from public.coworker_counts_by_status() a left join before b using (status)
       where a.coworkers <> coalesce(b.coworkers, 0) order by 1 $$,
    $$ values ('error', 1), ('idle', 2), ('waiting_human', 1), ('working', 1) $$,
    'each coworker switched on counts once, under the first of: working, waiting on someone, in error, at rest'
);

select is(has_function_privilege('authenticated', 'public.coworker_counts_by_status()', 'execute'), false, 'a signed-in person cannot call it');
select is(has_function_privilege('service_role', 'public.coworker_counts_by_status()', 'execute'), true, 'the admin can');

select * from finish();
rollback;
