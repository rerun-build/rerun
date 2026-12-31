-- `workspaces_last_activity` read every conversation of every coworker to keep the newest date: a call
-- cost as much as the history of its workspaces (RER-2059). Asked one coworker at a time, that date is
-- the first entry of `sessions_agent_updated_idx`; joined to `agents`, `max` reads them all.
-- Same dates, same signature, same rights.
--
-- The last sign of life of each workspace, human or coworker. A signal kept per person (the app, a
-- tab, a sign-in) counts for every workspace the person belongs to, and a day counts until its end:
-- in doubt, a workspace is awake. The days of the web app only exist since 2026-12-17: until they cover
-- a whole month, a sign-in still being refreshed stands for the visits they missed.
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
        (select max(c.updated_at) from public.foreman_conversations c where c.workspace_id = w.id),
        (select max(e.created_at) from public.rerun_usage_events e where e.workspace_id = w.id),
        (select max(d.day) + interval '1 day' from public.user_active_days d where d.workspace_id = w.id) at time zone 'utc',
        (select max(k.last_used_at) from public.api_keys k where k.workspace_id = w.id),
        (select max(r.last_seen_at) from public.remote_computers r where r.workspace_id = w.id),
        (select max(i.redeemed_at) from public.invitation_redemptions i where i.workspace_id = w.id),
        (select max(z.restored_at) from public.workspace_archives z where z.workspace_id = w.id),
        (select max(m.created_at) from public.workspace_members m where m.workspace_id = w.id),
        (select max(b.day) + interval '1 day' from public.app_build_days b join public.workspace_members m on m.user_id = b.user_id where m.workspace_id = w.id) at time zone 'utc',
        (select max(p.last_seen_at) from public.user_presence p join public.workspace_members m on m.user_id = p.user_id where m.workspace_id = w.id),
        case when now() < timestamptz '2027-01-16 00:00:00+00' then
            (select max(greatest(t.created_at, t.refreshed_at at time zone 'utc')) from public.auth_sessions t join public.workspace_members m on m.user_id = t.user_id where m.workspace_id = w.id)
        end
    )
    from public.workspaces w
    where w.id = any (p_workspace_ids);
$$;
