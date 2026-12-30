-- What the admin's usage page reads (20261230090000_admin_usage_stats): the runs per bucket and source,
-- the busiest workspaces, the cost of the Rerun models. Every row sits in June 2031, away from the seed.
-- Runs with `pnpm exec supabase test db` on the local stack; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(12);

insert into public.workspaces (id, icon_url, name) values (995801, '', 'Busy'), (995802, '', 'Tied, higher id'), (995800, '', null);
insert into public.spaces (id, workspace_id, name, col_start, row_start, col_end, row_end, visibility) values
    ('00000000-0000-0000-0000-000000195800', 995800, 'Open', 0, 0, 3, 3, 'workspace'),
    ('00000000-0000-0000-0000-000000195801', 995801, 'Open', 0, 0, 3, 3, 'workspace'),
    ('00000000-0000-0000-0000-000000195802', 995802, 'Open', 0, 0, 3, 3, 'workspace');
insert into public.agents (id, workspace_id, space_id, name, col, "row") values
    ('00000000-0000-0000-0000-0000001958a0', 995800, '00000000-0000-0000-0000-000000195800', 'tied-low', 1, 1),
    ('00000000-0000-0000-0000-0000001958a1', 995801, '00000000-0000-0000-0000-000000195801', 'busy-one', 1, 1),
    ('00000000-0000-0000-0000-0000001958a2', 995801, '00000000-0000-0000-0000-000000195801', 'busy-idle', 2, 1),
    ('00000000-0000-0000-0000-0000001958a3', 995802, '00000000-0000-0000-0000-000000195802', 'tied-high', 1, 1);
insert into public.agents (id, workspace_id, kind, space_id, name, engine_agent_id) values
    ('00000000-0000-0000-0000-0000001958f2', 995802, 'foreman', null, 'Chief of Staff', 'foreman');

-- The 2nd of June 2031 is a Monday: the window opens on Wednesday the 4th and ends before the 11th.
insert into public.sessions (agent_id, engine_session_id, source, created_at) values
    ('00000000-0000-0000-0000-0000001958a1', 'aus-too-old', 'api', '2031-05-27T23:59:59.999Z'),
    ('00000000-0000-0000-0000-0000001958a1', 'aus-before-1', 'schedule', '2031-05-28T00:00:00Z'),
    ('00000000-0000-0000-0000-0000001958a1', 'aus-before-2', 'dashboard', '2031-06-03T23:59:59.999Z'),
    ('00000000-0000-0000-0000-0000001958a1', 'aus-first', 'schedule', '2031-06-04T00:00:00Z'),
    ('00000000-0000-0000-0000-0000001958a1', 'aus-same-day', 'schedule', '2031-06-04T23:59:59.999Z'),
    ('00000000-0000-0000-0000-0000001958a0', 'aus-same-day-chat', 'dashboard', '2031-06-04T10:15:00Z'),
    ('00000000-0000-0000-0000-0000001958a3', 'aus-sunday', 'dashboard', '2031-06-08T23:00:00Z'),
    ('00000000-0000-0000-0000-0000001958f2', 'aus-chief-1', 'dashboard', '2031-06-09T00:00:00Z'),
    ('00000000-0000-0000-0000-0000001958f2', 'aus-chief-2', 'dashboard', '2031-06-10T23:59:59.999Z'),
    ('00000000-0000-0000-0000-0000001958f2', 'aus-chief-3', 'dashboard', '2031-06-10T12:00:00Z'),
    ('00000000-0000-0000-0000-0000001958f2', 'aus-after', 'trigger', '2031-06-11T00:00:00Z');

select results_eq(
    $$ select bucket, source::text, runs from public.session_counts_by_bucket('2031-05-28T00:00:00Z', '2031-06-04T00:00:00Z', '2031-06-11T00:00:00Z', 'day') order by bucket nulls first, source::text $$,
    $$ values
        (null::timestamptz, 'dashboard', 1::bigint),
        (null, 'schedule', 1),
        ('2031-06-04T00:00:00Z', 'dashboard', 1),
        ('2031-06-04T00:00:00Z', 'schedule', 2),
        ('2031-06-08T00:00:00Z', 'dashboard', 1),
        ('2031-06-09T00:00:00Z', 'dashboard', 1),
        ('2031-06-10T00:00:00Z', 'dashboard', 2) $$,
    'by day: the start is in, the end is out, what came before has no bucket'
);

select results_eq(
    $$ select bucket, sum(runs)::int from public.session_counts_by_bucket('2031-06-04T00:00:00Z', '2031-06-04T00:00:00Z', '2031-06-11T00:00:00Z', 'week') group by bucket order by bucket $$,
    $$ values ('2031-06-02T00:00:00Z'::timestamptz, 4), ('2031-06-09T00:00:00Z', 3) $$,
    'by week: weeks start on Monday, the first one holds the days of the window only'
);

select results_eq(
    $$ select bucket, runs::int from public.session_counts_by_bucket('2031-06-04T00:00:00Z', '2031-06-04T00:00:00Z', '2031-06-05T00:00:00Z', 'hour') order by bucket $$,
    $$ values ('2031-06-04T00:00:00Z'::timestamptz, 1), ('2031-06-04T10:00:00Z', 1), ('2031-06-04T23:00:00Z', 1) $$,
    'by hour'
);

set local timezone to 'Pacific/Auckland';
select is(
    (select sum(runs)::int from public.session_counts_by_bucket('2031-06-04T00:00:00Z', '2031-06-04T00:00:00Z', '2031-06-11T00:00:00Z', 'day') where bucket = '2031-06-04T00:00:00Z'),
    3, 'the buckets are UTC days whatever the timezone of the session'
);
set local timezone to 'UTC';

-- The way the page counted until then: everything since each boundary, then the differences.
select is_empty(
    $$ with days as (select generate_series(timestamptz '2031-06-04T00:00:00Z', '2031-06-10T00:00:00Z', interval '1 day') as day),
        before as (select day, (select count(*) from public.sessions where created_at >= day) - (select count(*) from public.sessions where created_at >= day + interval '1 day') as runs from days),
        now as (select bucket as day, sum(runs) as runs from public.session_counts_by_bucket('2031-06-04T00:00:00Z', '2031-06-04T00:00:00Z', '2031-06-11T00:00:00Z', 'day') group by bucket)
    select days.day from days join before using (day) left join now using (day) where before.runs <> coalesce(now.runs, 0) $$,
    'the same numbers as counting since each day'
);

select results_eq(
    $$ select workspace_id, name, runs, agents from public.top_workspaces_by_runs('2031-06-04T00:00:00Z', 10) $$,
    $$ values (995801::bigint, 'Busy'::text, 2::bigint, 2::bigint), (995800, null, 1, 1), (995802, 'Tied, higher id', 1, 1) $$,
    'the ranking: coworkers only, a tie goes to the lower id, a workspace without a name stays'
);
select results_eq(
    $$ select workspace_id from public.top_workspaces_by_runs('2031-06-04T00:00:00Z', 1) $$,
    $$ values (995801::bigint) $$,
    'the ranking stops at its limit'
);

insert into public.rerun_usage_events (workspace_id, model, tier, cost_micros, paid_by, created_at) values
    (995801, 'm', 'smart', 1000, 'rerun', '2031-06-03T23:59:59.999Z'),
    (995801, 'm', 'smart', 20, 'rerun', '2031-06-04T00:00:00Z'),
    (995802, 'm', 'smart', 3, 'rerun', '2031-06-10T23:59:59.999Z'),
    (995802, 'm', 'smart', 4000, 'rerun', '2031-06-11T00:00:00Z'),
    (995801, 'm', null, 7, 'rerun', '2031-06-05T00:00:00Z'),
    (995801, 'm', 'fast', 50000, 'organization', '2031-06-05T00:00:00Z');
select results_eq(
    $$ select tier, cost_micros from public.rerun_cost_by_tier('2031-06-04T00:00:00Z', '2031-06-11T00:00:00Z') where cost_micros > 0 order by tier nulls last $$,
    $$ values ('smart'::text, 23::bigint), (null, 7) $$,
    'the cost: the window only, a run without a tier kept, what an organization paid left out'
);

select ok(
    not exists (
        select from unnest(array['anon', 'authenticated']) as r(name), unnest(array[
            'public.session_counts_by_bucket(timestamptz, timestamptz, timestamptz, text)',
            'public.top_workspaces_by_runs(timestamptz, integer)',
            'public.rerun_cost_by_tier(timestamptz, timestamptz)'
        ]) as f(signature)
        where has_function_privilege(r.name, f.signature, 'execute')
    ), 'a browser can call none of the three'
);
select ok(
    has_function_privilege('service_role', 'public.session_counts_by_bucket(timestamptz, timestamptz, timestamptz, text)', 'execute')
        and has_function_privilege('service_role', 'public.top_workspaces_by_runs(timestamptz, integer)', 'execute')
        and has_function_privilege('service_role', 'public.rerun_cost_by_tier(timestamptz, timestamptz)', 'execute'),
    'the admin can call them'
);
select has_index('public', 'sessions', 'sessions_created_at_idx', array['created_at'], 'the runs of the last 24 hours are counted through an index');
select ok(
    'plan_cache_mode=force_custom_plan' = any ((select proconfig from pg_proc where oid = 'public.session_counts_by_bucket(timestamptz, timestamptz, timestamptz, text)'::regprocedure)::text[]),
    'the runs are planned on the dates of the call'
);

select * from finish();
rollback;
