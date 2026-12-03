-- A call cleared every scope older than its own window, so a 60 s caller (a published page's data)
-- wiped the 15 min counters of the second steps and the spent passkey challenges. A call now clears
-- its own scopes only; a scope nobody claims again goes after a day, longer than any window in use.
create or replace function public.claim_published_gate_attempt(p_scopes text[], p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
    v_cutoff timestamptz := now() - make_interval(secs => p_window_seconds);
    v_scope text;
    v_count integer;
    v_allowed boolean := true;
begin
    delete from public.published_gate_attempts where scope = any(p_scopes) and window_started_at < v_cutoff;
    delete from public.published_gate_attempts where window_started_at < now() - interval '1 day';

    foreach v_scope in array p_scopes loop
        insert into public.published_gate_attempts (scope) values (v_scope) on conflict (scope) do nothing;
        update public.published_gate_attempts set attempt_count = attempt_count + 1 where scope = v_scope returning attempt_count into v_count;
        if v_count > p_max then
            v_allowed := false;
        end if;
    end loop;

    return v_allowed;
end;
$$;

revoke execute on function public.claim_published_gate_attempt(text[], integer, integer) from public, anon, authenticated;
grant execute on function public.claim_published_gate_attempt(text[], integer, integer) to service_role;
