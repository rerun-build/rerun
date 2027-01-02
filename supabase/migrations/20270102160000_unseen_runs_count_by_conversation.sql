-- `unseen_runs` counts the runs of each conversation it tells, up to 500 a call. Postgres takes a conversation
-- for 7 notifications (it has 1 or 2) and a coworker for 181 (the busiest have tens of thousands), so each
-- count also read every notification of the coworker through `notifications_agent_event_idx`: about 300,000
-- index entries a call in production, and twice the time of the version before 20261230110000.
-- The count now looks the conversation up first: its `offset 0` keeps the other conditions out of the choice
-- of the index. The rest is word for word from 20261230110000, floor included.
--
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
                    from (
                        select e.agent_id, e.space_id, e.workspace_id, e.kind, e.recipients, e.created_at
                        from public.notifications e
                        where e.engine_session_id = run.engine_session_id
                        offset 0
                    ) d
                    where d.agent_id = run.agent_id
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
