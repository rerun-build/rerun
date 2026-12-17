-- What a call on a Rerun model took off the workspace's credit, next to what OpenRouter charged us
-- (`cost_micros`): the two part once the credit is sold at a margin (RERUN_CREDIT_PRICE_MULTIPLIER).
-- 0 on a call nobody was debited for. Null on every row written before: those were debited at cost.
alter table public.rerun_usage_events add column if not exists billed_micros bigint;

-- The credit spent since p_since, as the workspace was debited it: the model calls at their billed
-- price, the paid data calls at theirs.
create or replace function public.rerun_credit_usage(p_workspace_id bigint, p_since timestamptz)
returns table (day date, kind text, source text, engine_agent_id text, micros bigint, calls bigint)
language sql
stable
security invoker
set search_path = ''
as $$
    select
        (u.created_at at time zone 'UTC')::date as day,
        'ai' as kind,
        coalesce(u.tier, 'balanced') as source,
        u.engine_agent_id,
        sum(coalesce(u.billed_micros, u.cost_micros))::bigint as micros,
        count(*) as calls
    from public.rerun_usage_events u
    where u.workspace_id = p_workspace_id and u.created_at >= p_since and u.billed
    group by 1, 3, 4
    union all
    select
        (p.created_at at time zone 'UTC')::date as day,
        'data' as kind,
        regexp_replace(p.capability, '^treg\.', '') as source,
        p.engine_agent_id,
        sum(p.billed_micros)::bigint as micros,
        count(*) as calls
    from public.paid_data_events p
    where p.workspace_id = p_workspace_id and p.created_at >= p_since and p.billed_micros > 0
    group by 1, 3, 4
$$;

revoke execute on function public.rerun_credit_usage(bigint, timestamptz) from public, anon, authenticated;
