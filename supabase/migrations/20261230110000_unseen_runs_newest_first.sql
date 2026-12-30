-- `unseen_runs` joined and sorted every finished run of the last 14 days, messages included, before it
-- kept 500 conversations: a call cost as much as the history of the workspace. It now walks the runs
-- from the newest through `notifications_workspace_done_idx` and stops at 500 conversations; the runs of
-- a conversation are counted for those alone. The boxes and coworkers the caller sees are read once.
-- Same rows, same order, same floor.
--
-- A loop, not one query: the first run met of a conversation is its last one, so remembering the
-- conversations already told is enough. A query would have to look for a later run at each run, which
-- costs the square of the unread runs of one conversation.
--
-- Each `offset 0` keeps the planner from turning a lookup per run back into a join over the whole history,
-- and `enable_sort` from sorting that history: the index already gives the order.
-- A change to the select policy of `notifications` or `sessions` has to be carried here too.
do $migration$
declare
    floor_pattern constant text := 'coalesce\(r\.seen_at, ''([^'']+)''::timestamp';
    floor_literal text := substring(pg_get_functiondef('public.unseen_runs(integer)'::regprocedure) from floor_pattern);
begin
    if floor_literal is null then
        raise exception 'unseen_runs: no floor found in the current definition';
    end if;

    execute format($fn$
        create or replace function public.unseen_runs(p_workspace_id integer)
        returns table (session_id uuid, agent_id uuid, title text, source public.session_source, slug text, message text, last_at timestamptz, run_count integer, automation_name text)
        language plpgsql
        stable
        security definer
        set search_path = public
        set enable_sort = off
        as $body$
        declare
            caller constant uuid := auth.uid();
            window_start constant timestamptz := now() - interval '14 days';
            seen_agents constant uuid[] := array(select public.visible_agent_ids());
            seen_spaces constant uuid[] := array(select public.visible_space_ids());
            told uuid[] := '{}';
            run record;
        begin
            if p_workspace_id not in (select public.current_workspace_ids()) then
                return;
            end if;

            for run in
                select s.id, n.agent_id, n.engine_session_id, s.title, s.source, s.automation_name, n.metadata, n.message, n.created_at, r.unseen_since
                from (
                    select d.agent_id, d.space_id, d.engine_session_id, d.recipients, d.metadata, d.message, d.created_at
                    from public.notifications d
                    where d.workspace_id = p_workspace_id and d.kind = 'done' and d.created_at > window_start
                    order by d.created_at desc
                    offset 0
                ) n
                cross join lateral (
                    select c.id, c.title, c.source, c.automation_name
                    from public.sessions c
                    where c.engine_session_id = n.engine_session_id and c.agent_id = n.agent_id
                    offset 0
                ) s
                cross join lateral (
                    select coalesce(r.seen_at, %L::timestamptz) as unseen_since
                    from (select) one
                    left join public.session_reads r on r.session_id = s.id and r.user_id = caller
                    offset 0
                ) r
                where n.recipients ? caller::text
                  and n.created_at > r.unseen_since
                  and n.agent_id = any (seen_agents)
                  and (n.space_id is null or n.space_id = any (seen_spaces))
                order by n.created_at desc
            loop
                continue when run.id = any (told);
                told := told || run.id;

                session_id := run.id;
                agent_id := run.agent_id;
                title := run.title;
                source := run.source;
                slug := coalesce(run.metadata ->> 'scheduleSlug', run.metadata ->> 'triggerSlug');
                message := run.message;
                last_at := run.created_at;
                automation_name := run.automation_name;
                run_count := (
                    select count(*)::integer
                    from public.notifications d
                    where d.engine_session_id = run.engine_session_id
                      and d.agent_id = run.agent_id
                      and d.workspace_id = p_workspace_id
                      and d.kind = 'done'
                      and d.recipients ? caller::text
                      and d.created_at > window_start
                      and d.created_at > run.unseen_since
                      and (d.space_id is null or d.space_id = any (seen_spaces))
                );
                return next;

                exit when cardinality(told) = 500;
            end loop;
        end
        $body$
    $fn$, floor_literal);

    if substring(pg_get_functiondef('public.unseen_runs(integer)'::regprocedure) from floor_pattern) is distinct from floor_literal then
        raise exception 'unseen_runs: the floor changed while rewriting the function';
    end if;
end
$migration$;

revoke all on function public.unseen_runs(integer) from public, anon;
grant execute on function public.unseen_runs(integer) to authenticated;
