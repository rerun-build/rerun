-- A paid workspace nobody uses for a while goes to sleep: its engine's data is archived, its machine
-- given back, and it wakes on its own when someone returns or something calls it (RER-1907). Asleep is
-- not paused: nothing is owed, nothing expires, its apps stay connected.
alter table public.workspaces
    add column if not exists asleep_at timestamptz,
    -- Someone or something wants it back. Kept until a restore lands, so an empty pool is tried again.
    add column if not exists wake_requested_at timestamptz;

-- The session reads it, to greet whoever comes back rather than show them a paused workspace.
grant select (asleep_at) on table public.workspaces to anon, authenticated;

alter table public.workspace_archives
    -- Hashes of the webhook addresses that answered when the workspace fell asleep: only those wake it.
    add column if not exists trigger_keys text[],
    -- When the object was erased by hand, for the archives no rule of the bucket expires.
    add column if not exists object_erased_at timestamptz;

-- What reached a sleeping workspace from outside, delivered once its machine is back.
create table if not exists public.workspace_held_signals (
    id uuid primary key default gen_random_uuid(),
    workspace_id integer not null references public.workspaces (id) on delete cascade,
    kind text not null check (kind in ('trigger', 'slack', 'telegram')),
    -- Sealed by the hub: a webhook carries whatever its caller put in it.
    sealed text not null,
    attempts smallint not null default 0,
    claimed_at timestamptz,
    created_at timestamptz not null default now()
);

create index if not exists workspace_held_signals_workspace_idx on public.workspace_held_signals (workspace_id, created_at);

alter table public.workspace_held_signals enable row level security;
revoke all on table public.workspace_held_signals from anon, authenticated;
grant select, insert, update, delete on table public.workspace_held_signals to service_role;

create policy two_step_required on public.workspace_held_signals as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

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
        (select max(s.updated_at) from public.sessions s join public.agents a on a.id = s.agent_id where a.workspace_id = w.id),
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

revoke execute on function public.workspaces_last_activity(integer[]) from public, anon, authenticated;
grant execute on function public.workspaces_last_activity(integer[]) to service_role;
