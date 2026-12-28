-- The free tools of rerun.build that call a model (the prompt optimizer's rewrite) are held to a
-- number of calls per visitor and in all, per UTC day. The landing runs on several instances, so the
-- counts live in app_usage_counters, under the action 'tool_rewrite': the scope 'tool-visitor:' plus a
-- hash of the caller, or 'tool:all' for the day's total, the period the UTC day. Nothing of what was
-- sent is kept.

-- Takes one call out of the visitor's day and out of the day's total, or answers which of the two is
-- full. The days before today are deleted on the way: no count is kept past its day. Rows are locked
-- in a fixed order (claim_app_quota's rule) so two calls queue up instead of deadlocking.
create or replace function public.claim_tool_rewrite(p_visitor text, p_visitor_max integer, p_day_max integer)
returns table (claimed boolean, reason text, visitor_left integer)
language plpgsql
security definer
set search_path to 'public'
as $$
declare
    v_day text := to_char((now() at time zone 'utc')::date, 'YYYY-MM-DD');
    v_scope text := 'tool-visitor:' || p_visitor;
    v_visitor integer;
    v_all integer;
begin
    delete from public.app_usage_counters where action = 'tool_rewrite' and period < v_day;

    insert into public.app_usage_counters (scope, action, period) values ('tool:all', 'tool_rewrite', v_day), (v_scope, 'tool_rewrite', v_day) on conflict do nothing;
    perform 1 from public.app_usage_counters where action = 'tool_rewrite' and period = v_day and scope in ('tool:all', v_scope) order by scope for update;
    select count into v_all from public.app_usage_counters where scope = 'tool:all' and action = 'tool_rewrite' and period = v_day;
    select count into v_visitor from public.app_usage_counters where scope = v_scope and action = 'tool_rewrite' and period = v_day;

    if v_visitor >= p_visitor_max then
        return query select false, 'visitor_cap'::text, 0;
        return;
    end if;
    if v_all >= p_day_max then
        return query select false, 'daily_cap'::text, greatest(p_visitor_max - v_visitor, 0);
        return;
    end if;

    update public.app_usage_counters set count = count + 1, updated_at = now()
    where action = 'tool_rewrite' and period = v_day and scope in ('tool:all', v_scope);
    return query select true, null::text, p_visitor_max - v_visitor - 1;
end;
$$;

-- Gives a call back when the model failed: a failure does not count against the visitor.
create or replace function public.release_tool_rewrite(p_visitor text)
returns void
language sql
security definer
set search_path to 'public'
as $$
    update public.app_usage_counters set count = greatest(count - 1, 0), updated_at = now()
    where action = 'tool_rewrite' and period = to_char((now() at time zone 'utc')::date, 'YYYY-MM-DD')
        and scope in ('tool:all', 'tool-visitor:' || p_visitor);
$$;

revoke execute on function public.claim_tool_rewrite(text, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_tool_rewrite(text, integer, integer) to service_role;
revoke execute on function public.release_tool_rewrite(text) from public, anon, authenticated;
grant execute on function public.release_tool_rewrite(text) to service_role;
