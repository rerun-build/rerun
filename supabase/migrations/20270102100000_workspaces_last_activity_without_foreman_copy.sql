-- The last sign of life of each workspace, without foreman_conversations: the conversations of the Chief of
-- Staff are in `sessions`, and that table was only a copy of them for builds of the app no longer accepted.
-- Same as in 20261231101733 otherwise.
create or replace function public.workspaces_last_activity(p_workspace_ids integer[])
returns table (workspace_id integer, last_activity_at timestamptz)
language sql
stable
set search_path to ''
as $$
    select w.id, greatest(
        w.created_at,
        w.first_paid_at,
        (select max((select max(s.updated_at) from public.sessions s where s.agent_id = a.id)) from public.agents a where a.workspace_id = w.id),
        (select max(e.created_at) from public.rerun_usage_events e where e.workspace_id = w.id),
        (select max(d.day) + interval '1 day' from public.user_active_days d where d.workspace_id = w.id) at time zone 'utc',
        (select max(k.last_used_at) from public.api_keys k where k.workspace_id = w.id),
        (select max(r.last_seen_at) from public.remote_computers r where r.workspace_id = w.id),
        (select max(i.redeemed_at) from public.invitation_redemptions i where i.workspace_id = w.id),
        (select max(z.restored_at) from public.workspace_archives z where z.workspace_id = w.id),
        (select max(m.created_at) from public.workspace_members m where m.workspace_id = w.id),
        (select max(b.day) + interval '1 day' from public.app_build_days b join public.workspace_members m on m.user_id = b.user_id where m.workspace_id = w.id) at time zone 'utc',
        (select max(p.last_seen_at) from public.user_presence p join public.workspace_members m on m.user_id = p.user_id where m.workspace_id = w.id),
        (select max(f.last_visited_on) + interval '1 day' from public.published_files f where f.workspace_id = w.id) at time zone 'utc',
        case when now() < timestamptz '2027-01-16 00:00:00+00' then
            (select max(greatest(t.created_at, t.refreshed_at at time zone 'utc')) from public.auth_sessions t join public.workspace_members m on m.user_id = t.user_id where m.workspace_id = w.id)
        end
    )
    from public.workspaces w
    where w.id = any (p_workspace_ids);
$$;
