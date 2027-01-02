-- How many coworkers are working, waiting on someone, in error or at rest, for the admin's usage page:
-- read from their conversations, `agents.status` being no longer kept in step (RER-2168). In the order of
-- `computeAgentStatus` (apps/ui/lib/board/types.ts).
create or replace function public.coworker_counts_by_status()
returns table (status public.agent_status, coworkers bigint)
language sql
stable
security invoker
set search_path = ''
as $$
    with live as (
        select s.agent_id, max(case
            when s.status = 'working' then 4
            when s.status in ('awaiting_question', 'awaiting_approval', 'awaiting_connector', 'awaiting_ack') then 3
            when s.status = 'error' then 2
            else 1
        end) as rank
        from public.sessions s
        where s.status <> 'idle'
        group by s.agent_id
    )
    select (case live.rank when 4 then 'working' when 3 then 'waiting_human' when 2 then 'error' when 1 then 'waiting_human' else 'idle' end)::public.agent_status, count(*)
    from public.agents a
    left join live on live.agent_id = a.id
    where a.kind = 'coworker' and a.disabled_at is null
    group by 1
$$;

revoke execute on function public.coworker_counts_by_status() from public, anon, authenticated;
grant execute on function public.coworker_counts_by_status() to service_role;
