-- What the admin's usage page counts, grouped in the database: it used to page through every session of
-- the week and every usage event of the window to add them up itself (RER-1958).

-- Runs from `p_from` to `p_end` (excluded) per UTC hour, day or week (`p_bucket`, as date_trunc reads it)
-- and per source. What came before, from `p_since`, is one row per source with no bucket.
-- Planned on the dates of each call (plpgsql, force_custom_plan): planned blind, as a `language sql` body
-- is, Postgres takes the index below for two months of sessions, twice as slow as reading the table.
create or replace function public.session_counts_by_bucket(p_since timestamptz, p_from timestamptz, p_end timestamptz, p_bucket text)
returns table (bucket timestamptz, source public.session_source, runs bigint)
language plpgsql
stable
security invoker
set search_path = ''
set plan_cache_mode = force_custom_plan
as $$
begin
    return query
    select case when s.created_at >= p_from then date_trunc(p_bucket, s.created_at, 'UTC') end, s.source, count(*)
    from public.sessions s
    where s.created_at >= p_since and s.created_at < p_end
    group by 1, 2;
end
$$;

-- The workspaces whose coworkers ran the most since `p_since`, with how many coworkers each has.
create or replace function public.top_workspaces_by_runs(p_since timestamptz, p_limit integer)
returns table (workspace_id bigint, name text, runs bigint, agents bigint)
language sql
stable
security invoker
set search_path = ''
as $$
    with top as (
        select a.workspace_id, count(*) as runs
        from public.sessions s
        join public.agents a on a.id = s.agent_id
        where a.kind = 'coworker' and s.created_at >= p_since
        group by a.workspace_id
        order by runs desc, a.workspace_id
        limit p_limit
    )
    select w.id, w.name::text, top.runs, (select count(*) from public.agents a where a.workspace_id = top.workspace_id and a.kind = 'coworker')
    from top
    join public.workspaces w on w.id = top.workspace_id
    order by top.runs desc, w.id
$$;

-- What the Rerun models cost from `p_from` to `p_end` (excluded), per tier. The dates are a filter of the
-- sum on purpose: in the `where`, they send Postgres through the (workspace_id, created_at) index, which
-- cannot seek on a date alone and took 3 to 7 seconds where reading the whole table takes 0.2.
create or replace function public.rerun_cost_by_tier(p_from timestamptz, p_end timestamptz)
returns table (tier text, cost_micros bigint)
language sql
stable
security invoker
set search_path = ''
as $$
    select e.tier, coalesce(sum(e.cost_micros) filter (where e.created_at >= p_from and e.created_at < p_end), 0)::bigint
    from public.rerun_usage_events e
    where e.paid_by = 'rerun'
    group by e.tier
$$;

revoke execute on function public.session_counts_by_bucket(timestamptz, timestamptz, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.top_workspaces_by_runs(timestamptz, integer) from public, anon, authenticated;
revoke execute on function public.rerun_cost_by_tier(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.session_counts_by_bucket(timestamptz, timestamptz, timestamptz, text) to service_role;
grant execute on function public.top_workspaces_by_runs(timestamptz, integer) to service_role;
grant execute on function public.rerun_cost_by_tier(timestamptz, timestamptz) to service_role;

-- The runs of the last 24 hours, on the admin's overview. Last: building it holds the writes of the table.
create index if not exists sessions_created_at_idx on public.sessions (created_at);
